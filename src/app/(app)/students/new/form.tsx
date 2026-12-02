"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { LoaderCircle, Plus, Trash, TriangleExclamationPoint } from "lucide-react";
import { buttonClass, Card, Field, Input, Select, Textarea } from "@/components/ui";
import { useAction, useDebounced } from "@/components/client";
import { admitStudentAction, checkDuplicateAction } from "@/server/actions/people";
import { cn } from "@/lib/utils";

type G = { title: string; firstName: string; lastName: string; relationship: string; phone: string; email: string; preferredChannel: "whatsapp" | "sms" | "email" };
const blankG = (): G => ({ title: "", firstName: "", lastName: "", relationship: "Mother", phone: "", email: "", preferredChannel: "whatsapp" });

export function AdmitForm({ classes, households, defaultHousehold }: { classes: { id: string; name: string }[]; households: { id: string; label: string; kids: string }[]; defaultHousehold?: string }) {
  const router = useRouter();
  const [mode, setMode] = useState<"new" | "existing">(defaultHousehold ? "existing" : "new");
  const [hh, setHh] = useState(defaultHousehold ?? "");
  const [st, setSt] = useState({ firstName: "", middleName: "", lastName: "", preferredName: "", dateOfBirth: "", gender: "female" as "female" | "male" | "unspecified", classId: classes[0]?.id ?? "", admissionDate: new Date().toISOString().slice(0, 10), status: "active" as "active" | "applicant", medicalNotes: "", notes: "" });
  const [guardians, setGuardians] = useState<G[]>([blankG()]);
  const [address, setAddress] = useState("");
  const [dups, setDups] = useState<{ id: string; name: string; admissionNo: string; reasons: string[] }[]>([]);
  const [ack, setAck] = useState(false);
  const probe = useDebounced(JSON.stringify({ f: st.firstName, l: st.lastName, d: st.dateOfBirth, p: guardians[0]?.phone }), 400);
  useEffect(() => {
    const v = JSON.parse(probe);
    if (v.f.length < 2 || v.l.length < 2) { setDups([]); return; }
    checkDuplicateAction({ firstName: v.f, lastName: v.l, dateOfBirth: v.d || undefined, guardianPhone: mode === "new" ? v.p : undefined }).then((d) => { setDups(d); setAck(false); });
  }, [probe, mode]);
  const [save, pending] = useAction(admitStudentAction, { onSuccess: () => router.push("/students") });
  const setG = (i: number, patch: Partial<G>) => setGuardians((g) => g.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const submit = () => save({
    householdId: mode === "existing" ? hh : undefined,
    household: mode === "new" ? { name: `${guardians[0]?.lastName || st.lastName} Family`, address, guardians: guardians.map((g, i) => ({ ...g, isBillingContact: i === 0 })) } : undefined,
    student: { ...st, middleName: st.middleName || undefined, preferredName: st.preferredName || undefined, dateOfBirth: st.dateOfBirth || undefined },
    allowDuplicate: ack,
  });
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="space-y-4">
        <Card className="p-6">
          <h2 className="text-[16px] font-semibold">Student</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <Field label="First name" required><Input value={st.firstName} onChange={(e) => setSt({ ...st, firstName: e.target.value })} /></Field>
            <Field label="Middle name"><Input value={st.middleName} onChange={(e) => setSt({ ...st, middleName: e.target.value })} /></Field>
            <Field label="Last name" required><Input value={st.lastName} onChange={(e) => setSt({ ...st, lastName: e.target.value })} /></Field>
            <Field label="Preferred name"><Input value={st.preferredName} onChange={(e) => setSt({ ...st, preferredName: e.target.value })} /></Field>
            <Field label="Date of birth"><Input type="date" value={st.dateOfBirth} onChange={(e) => setSt({ ...st, dateOfBirth: e.target.value })} /></Field>
            <Field label="Gender"><Select value={st.gender} onChange={(e) => setSt({ ...st, gender: e.target.value as typeof st.gender })}><option value="female">Female</option><option value="male">Male</option><option value="unspecified">Prefer not to say</option></Select></Field>
            <Field label="Class" required><Select value={st.classId} onChange={(e) => setSt({ ...st, classId: e.target.value })}>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
            <Field label="Admission date"><Input type="date" value={st.admissionDate} onChange={(e) => setSt({ ...st, admissionDate: e.target.value })} /></Field>
            <Field label="Status" hint="Applicants join at the next rollover."><Select value={st.status} onChange={(e) => setSt({ ...st, status: e.target.value as typeof st.status })}><option value="active">Active (enrolled now)</option><option value="applicant">Applicant (new intake)</option></Select></Field>
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <Field label="Medical / allergy notes" hint="Visible only to staff with welfare access."><Textarea value={st.medicalNotes} onChange={(e) => setSt({ ...st, medicalNotes: e.target.value })} /></Field>
            <Field label="Other notes"><Textarea value={st.notes} onChange={(e) => setSt({ ...st, notes: e.target.value })} /></Field>
          </div>
        </Card>
        <Card className="p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-[16px] font-semibold">Household</h2>
            <div className="inline-flex rounded-full bg-line-2 p-1 text-[13px]">
              {(["new", "existing"] as const).map((m) => <button key={m} onClick={() => setMode(m)} className={cn("rounded-full px-3 py-1 font-medium", mode === m ? "bg-white shadow-card" : "text-muted")}>{m === "new" ? "New family" : "Sibling of an existing family"}</button>)}
            </div>
          </div>
          {mode === "existing" ? (
            <Field label="Family" className="mt-4"><Select value={hh} onChange={(e) => setHh(e.target.value)}><option value="">Choose a household…</option>{households.map((h) => <option key={h.id} value={h.id}>{h.label} — {h.kids}</option>)}</Select></Field>
          ) : (
            <div className="mt-4 space-y-4">
              {guardians.map((g, i) => (
                <div key={i} className="rounded-2xl bg-line-2/50 p-4">
                  <div className="mb-3 flex items-center justify-between text-[13px] font-semibold">{i === 0 ? "Primary guardian (billing contact)" : `Guardian ${i + 1}`}{i > 0 && <button onClick={() => setGuardians((x) => x.filter((_, j) => j !== i))} className="text-muted hover:text-owing" aria-label="Remove guardian"><Trash className="size-4" /></button>}</div>
                  <div className="grid gap-3 sm:grid-cols-4">
                    <Field label="Title"><Select value={g.title} onChange={(e) => setG(i, { title: e.target.value })}><option value="">—</option>{["Mrs.", "Mr.", "Ms.", "Dr.", "Chief", "Engr.", "Prof."].map((t) => <option key={t}>{t}</option>)}</Select></Field>
                    <Field label="First name" required><Input value={g.firstName} onChange={(e) => setG(i, { firstName: e.target.value })} /></Field>
                    <Field label="Last name" required><Input value={g.lastName} onChange={(e) => setG(i, { lastName: e.target.value })} /></Field>
                    <Field label="Relationship"><Select value={g.relationship} onChange={(e) => setG(i, { relationship: e.target.value })}>{["Mother", "Father", "Guardian", "Grandparent", "Aunt", "Uncle", "Sponsor"].map((r) => <option key={r}>{r}</option>)}</Select></Field>
                    <Field label="Phone" hint="Nigerian mobile, e.g. 0803 123 4567"><Input value={g.phone} onChange={(e) => setG(i, { phone: e.target.value })} inputMode="tel" /></Field>
                    <Field label="Email"><Input type="email" value={g.email} onChange={(e) => setG(i, { email: e.target.value })} /></Field>
                    <Field label="Prefers"><Select value={g.preferredChannel} onChange={(e) => setG(i, { preferredChannel: e.target.value as G["preferredChannel"] })}><option value="whatsapp">WhatsApp</option><option value="sms">SMS</option><option value="email">Email</option></Select></Field>
                  </div>
                </div>
              ))}
              <button onClick={() => setGuardians((g) => [...g, { ...blankG(), relationship: "Father", lastName: g[0]?.lastName ?? "" }])} className={buttonClass("secondary", "sm")}><Plus className="size-4" />Add guardian</button>
              <Field label="Home address"><Input value={address} onChange={(e) => setAddress(e.target.value)} /></Field>
            </div>
          )}
        </Card>
      </div>
      <div className="space-y-4 lg:sticky lg:top-24 lg:self-start">
        {dups.length > 0 && (
          <Card className="border-pending/40 bg-pending-soft p-5">
            <div className="flex items-center gap-2 text-[14px] font-semibold text-pending-ink"><TriangleExclamationPoint className="size-4" />Possible duplicate</div>
            <ul className="mt-3 space-y-2 text-[13px]">
              {dups.map((d) => <li key={d.id}><Link href={`/students/${d.id}`} target="_blank" className="font-medium underline">{d.name} ({d.admissionNo})</Link><div className="text-[12px] text-pending-ink">{d.reasons.join(" · ")}</div></li>)}
            </ul>
            <label className="mt-4 flex items-start gap-2 text-[12.5px]"><input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} className="mt-0.5" />This is a different child — admit anyway.</label>
          </Card>
        )}
        <Card className="p-5">
          <p className="text-[13px] text-muted">An admission number is assigned automatically. The student appears on the next invoice run for their class.</p>
          <button onClick={submit} disabled={pending || (dups.length > 0 && !ack) || !st.firstName || !st.lastName || (mode === "existing" && !hh)} className={buttonClass("primary", "lg", "mt-4 w-full")}>
            {pending && <LoaderCircle className="size-4 animate-spin" />}Admit student
          </button>
        </Card>
      </div>
    </div>
  );
}
