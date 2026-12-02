# Klas — school finance, finally effortless

Klas is a finance-first operating system for Nigerian creche, nursery and primary schools. It replaces
spreadsheets and notebooks with one auditable workspace for billing, payments, balances, payroll, expenses,
budgets, reporting and term transitions — in Naira, on the Africa/Lagos clock.

Built from the *Klas Product Requirements & Technical Specification v2.0*.

## Quick start

Requires Node.js 20+ (22 recommended).

```bash
npm install
```

```bash
cp .env.example .env.local
```

```bash
npm run setup
```

```bash
npm run dev
```

Open <http://localhost:3000>. `npm run setup` creates `data/klas.db` and loads **Brightfield Academy**, a
fictional Lagos school with ~160 students, four terms of history, payroll, expenses and live situations to
explore (a lagging class, a possible duplicate payment, a bounced cheque, an over-budget line, unallocated
transfers). To pin the demo's "today", set `KLAS_TODAY=2026-12-01` in `.env.local`.

Sign in with any demo role — password `klas-demo`:

| Role | Email | Sees |
|---|---|---|
| Proprietor | owner@klas.demo | Everything, approvals |
| Bursar | bursar@klas.demo | Fees, payments, debtors, reminders, imports |
| Accountant | accountant@klas.demo | Expenses (approve), budgets, payroll prep, reports |
| Administrator | admin@klas.demo | Admissions, services, inventory, rollover prep |
| HR / Payroll | hr@klas.demo | Staff, bank details, payroll |
| Class teacher | teacher@klas.demo | Primary 3A class list and rosters only |
| Auditor | auditor@klas.demo | Read-only finance, reports, audit log |

A new school can sign up at `/signup`; it is provisioned with Creche–Primary 6, a three-term calendar and Naira
defaults, and a readiness checklist guides setup until the first term is activated.

## What's inside

**Overview** — financial command centre: expected fees, collected (with the denominator shown), outstanding
split into this term and brought-forward, credits held, expenses, payroll commitment, net cash movement,
12-month cash-in vs cash-out, collection rate gauge, collection by class, arrears aging, daily collection
heatmap, section rings, recent receipts, and prioritised Copilot insights. Every number drills down.

**Students & families** — student profiles with ledger, invoices, term summaries, timeline, guardians (contacts
and medical notes permission-restricted), siblings, services and discounts; households with combined balances
and credit; admission with live duplicate detection; withdraw/transfer/graduate without losing history.

**Fees & payments** — versioned fee templates per class and term; draft → review → publish invoice runs that
never double-bill; sibling/staff/scholarship/hardship discounts with stacking, priority, caps and approvals;
debit notes, credit notes, waivers, disputes and cancellations; a record-payment flow that splits one transfer
across siblings and invoice items, warns about duplicates, is idempotent, and holds overpayments as credit;
reversals and un-allocations with reasons; refunds; printable receipts shared by WhatsApp/email; debtors and
aging by invoice, household or brought-forward arrears.

**Operations** — guided term rollover (pre-flight, placement & exceptions, carry-forward preview, locked
publish, controlled rollback); expenses with evidence uploads, split allocation, thresholds and maker-checker;
budgets with variance, utilisation and forecast-overspend alerts; staff directory; payroll runs
(Draft → Reviewed → Approved → Disbursed) with allowances, pension, estimated PAYE, loan recovery, payslips and a
bank schedule; bus manifests and club rosters that keep enrolment and payment separate; uniforms/books stock
with linked, never-duplicated deductions and replacement reminders.

**Insight & admin** — report catalogue with CSV/Excel exports (identity, filters and timestamp in every file,
exports audit-logged, sensitive ones watermarked); fee reminders with templates, placeholders, preview,
quiet hours, opt-outs, frequency caps and a delivery log; spreadsheet import (CSV/XLSX) with column mapping,
row-level validation, editable preview, exception report, test run and explicit commit; audit log with
before/after; settings for school profile, numbering, policies, academic calendar, promotion map, users and a
permission matrix.

**Klas Copilot** — ask "who owes the most in Primary 3?", "forecast the next 90 days", "any duplicate
payments?" or "draft reminders for parents more than 30 days late". Answers come from deterministic
calculations with citations and data-quality notes; it never sends or changes anything without confirmation,
and respects role permissions. Add `ANTHROPIC_API_KEY` to let Claude interpret free-form questions (figures
still come from Klas). Available as a page, a dashboard dock and from ⌘K search.

Also: ⌘K global search across students, parents, admission numbers, receipts and bank references; in-app
notifications (budget thresholds, approvals, low stock, rollover, unmatched payments); offline banner;
printable statements, invoices, receipts and payslips; a Paystack-compatible webhook with signature
verification and idempotency; and `/api/v1` endpoints.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm run setup` | Migrate and seed the demo school (skips if the database already has data) |
| `npm test` | Financial-invariant and calculation tests (Vitest, in-memory database) |
| `npm run lint` | TypeScript type-check |
| `npm run build` / `npm start` | Production build and server |
| `npm run db:generate` | Generate a migration after editing `src/server/db/schema.ts` |

## Configuration

See `.env.example`. Key variables: `DATABASE_PATH`, `ANTHROPIC_API_KEY` (optional Copilot NL layer),
`PAYSTACK_SECRET_KEY` (optional online-payment webhook at `/api/v1/webhooks/paystack`, expects checkout
metadata `{ school_id, household_code }`), `KLAS_TODAY` (demo clock).

## Deployment

The app is a single Next.js server with an embedded SQLite database — ideal for a small VPS:

```bash
docker build -t klas .
```

```bash
docker run -p 3000:3000 -v klas-data:/app/data klas
```

Run `npm run setup` (or start empty and use `/signup`) against the mounted volume. Put the server behind HTTPS
(cookies are `Secure` in production). Back up `data/` (database and uploads) regularly and test restores.
For multi-campus scale, see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for moving to PostgreSQL and object storage.

## Hosting on Vercel (demo)

The repo is Vercel-ready (`vercel.json`, `npm run vercel-build`). Import the GitHub repository in Vercel —
no settings or environment variables are required. During the build, the demo school is seeded into
`data/demo.db`, which ships with the serverless functions; each function instance copies it to `/tmp`.

Because Vercel functions have no persistent disk, **this is a resettable demo**: changes work but are lost on
cold starts and aren't shared between instances, and a banner says so. For a production school on Vercel,
point Klas at a hosted database (e.g. Turso/libSQL or Postgres) — see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) —
or run the Docker image on a server with a volume. Optional env vars: `ANTHROPIC_API_KEY`, `PAYSTACK_SECRET_KEY`,
`KLAS_TODAY` (defaults to 2026-12-01 on Vercel so the seeded term looks current).

## Compliance notes

Payroll statutory deductions (pension, PAYE) are configurable estimates and must be validated with a qualified
Nigerian payroll/tax professional before filing. Confirm obligations under the Nigeria Data Protection Act and
payment regulations before launch; Klas makes no certification claims.
