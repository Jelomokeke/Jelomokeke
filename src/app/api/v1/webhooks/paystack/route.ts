import { createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { newId } from "@/lib/ids";
import { notify, systemCtx } from "@/server/services/core";
import { recordPayment } from "@/server/services/payments";

/**
 * Payment-gateway webhook (Paystack-compatible).
 * - Verifies the HMAC-SHA512 signature over the raw body before trusting anything.
 * - Idempotent: a provider reference is processed once (webhook_events unique index + payment idempotency key).
 * - Expects metadata { school_id, household_code } set when the checkout was initialised.
 */
export async function POST(req: Request) {
  const secret = process.env.PAYSTACK_SECRET_KEY;
  if (!secret) return NextResponse.json({ error: "gateway not configured" }, { status: 503 });
  const raw = await req.text();
  const sig = req.headers.get("x-paystack-signature") ?? "";
  const expected = createHmac("sha512", secret).update(raw).digest("hex");
  if (sig.length !== expected.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
    return NextResponse.json({ error: "invalid signature" }, { status: 401 });
  }
  let event: { event?: string; data?: { reference?: string; amount?: number; paid_at?: string; channel?: string; customer?: { email?: string }; metadata?: { school_id?: string; household_code?: string; payer_name?: string } } };
  try { event = JSON.parse(raw); } catch { return NextResponse.json({ error: "bad json" }, { status: 400 }); }
  const ref = event.data?.reference;
  if (event.event !== "charge.success" || !ref) return NextResponse.json({ received: true, ignored: true });

  const already = db.select().from(schema.webhookEvents).where(and(eq(schema.webhookEvents.provider, "paystack"), eq(schema.webhookEvents.eventKey, ref))).get();
  if (already) return NextResponse.json({ received: true, duplicate: true, outcome: already.outcome });

  const schoolId = event.data?.metadata?.school_id;
  const school = schoolId ? db.select().from(schema.schools).where(eq(schema.schools.id, schoolId)).get() : undefined;
  const hh = school && event.data?.metadata?.household_code
    ? db.select().from(schema.households).where(and(eq(schema.households.schoolId, school.id), eq(schema.households.code, event.data.metadata.household_code))).get()
    : undefined;
  let outcome = "unmatched";
  let paymentId: string | null = null;
  if (school && hh && event.data?.amount && event.data.amount > 0) {
    const ctx = systemCtx(school.id, "Paystack webhook");
    const r = recordPayment(ctx, {
      householdId: hh.id, amountKobo: event.data.amount, method: "online", reference: ref, payerName: event.data.metadata?.payer_name ?? event.data.customer?.email ?? null,
      transactionDate: (event.data.paid_at ?? new Date().toISOString()).slice(0, 10), source: "gateway", idempotencyKey: `paystack:${ref}`,
    });
    outcome = r.duplicate ? "duplicate" : "recorded";
    paymentId = r.paymentId;
  } else if (school) {
    notify(db, school.id, { roles: ["bursar", "proprietor"], type: "payment", severity: "warning", title: "Online payment couldn't be matched", body: `Reference ${ref} — check the gateway dashboard and record it manually.`, link: "/payments" });
  }
  db.insert(schema.webhookEvents).values({ id: newId(), schoolId: school?.id ?? null, provider: "paystack", eventKey: ref, payload: event as never, outcome, paymentId }).onConflictDoNothing().run();
  return NextResponse.json({ received: true, outcome });
}
