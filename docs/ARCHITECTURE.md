# Klas architecture

## Layers

```
src/app/(app)/…            Pages (React Server Components) — read via services, render UI
src/app/(auth)/…           Sign-in and school sign-up
src/app/api/v1/…           Versioned HTTP endpoints: exports, files, health, students, payment webhook
src/server/actions/…       Server actions — authenticate, check permission, call a service, return ActionResult
src/server/services/…      Business logic. All money maths, validation, permissions and audit live here
src/server/db/schema.ts    Drizzle schema (SQLite); migrations in /drizzle
src/components/…           Design system (ui.tsx), client helpers, charts, shell, Copilot UI
```

Every mutation goes **action → service**. Services re-check permissions (`assertCan`) so nothing depends on
the UI hiding a button. Every query filters on `schoolId` (tenant isolation) and the actor's context is
re-read from the database on every request, so revoking a role takes effect immediately.

## Financial integrity

| Rule (spec §8.1) | Where |
|---|---|
| Integer kobo, never floats | `lib/money.ts`, every `*_kobo` column |
| Posted records are never deleted | payments/allocations/expenses are *reversed*; invoices are *cancelled* or adjusted with numbered debit/credit notes |
| Allocations ≤ received amount and ≤ item balance | `services/payments.ts › recordPayment / allocateFunds` |
| Invoice balance = lines − discounts − credit notes − active allocations | `services/billing.ts › recomputeInvoice` (single source of truth) |
| Invoice snapshot preserved | `invoices.snapshot` written at generation/publish; template edits bump a version |
| Carry-forwards exactly once | `carry_forwards` unique index + rollover pre-flight "rerun" check; arrears remain on their source invoice |
| Idempotency | `payments.idempotency_key` (UI generates one per form), gateway `webhook_events` unique (provider, reference) |
| Sequential human numbers, random IDs | school counters taken inside the same transaction; UUID primary keys |
| Audit trail | `services/core.ts › audit()` on every financial, admin and permission change |

Deterministic calculations are isolated in **pure modules** — `fee-engine.ts` (assessment, discounts,
payable summary, allocation planning) and `payroll.ts › computePayslip` — and covered by `tests/`.

## Klas Copilot

`services/copilot.ts` exposes a set of deterministic *tools* (overview, collection rate, debtors, a student's
balance, payroll, expenses, forecast, anomalies, services, reminders, insights, credits). Each tool checks the
caller's permissions, computes figures with the analytics services, and returns blocks + citations +
data-quality notes. Write actions (sending reminders) come back as proposals the user must confirm.

With `ANTHROPIC_API_KEY` set, `copilot-llm.ts` lets Claude choose the tool and phrase the answer. The model
receives only the tool's summarised output (no contact details), cannot do arithmetic for us, and any failure
falls back to the built-in intent engine.

## Scaling beyond SQLite

The schema is portable Drizzle. To move to PostgreSQL: switch `drizzle.config.ts` to `dialect: "postgresql"`,
change `sqliteTable` imports to `pgTable`, and replace the synchronous `db.transaction` callbacks with async ones.
Uploaded evidence is written under `data/uploads/<school>/…` by `server/uploads.ts`; swap that module for S3/GCS.
