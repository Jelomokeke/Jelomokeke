"use client";

import { useActionState, useTransition } from "react";
import { LoaderCircle } from "lucide-react";
import { loginAction, demoLoginAction } from "@/server/actions/shell";
import { buttonClass, Field, Input, Callout } from "@/components/ui";

const DEMO = [
  { email: "owner@klas.demo", role: "Proprietor" },
  { email: "bursar@klas.demo", role: "Bursar" },
  { email: "accountant@klas.demo", role: "Accountant" },
  { email: "admin@klas.demo", role: "Administrator" },
  { email: "hr@klas.demo", role: "HR / Payroll" },
  { email: "teacher@klas.demo", role: "Teacher" },
  { email: "auditor@klas.demo", role: "Auditor" },
];

export function LoginForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState(loginAction, null as { error?: string } | null);
  const [demoPending, start] = useTransition();
  return (
    <>
      <form action={action} className="mt-8 space-y-4">
        <input type="hidden" name="next" value={next} />
        <Field label="Email" htmlFor="email"><Input id="email" name="email" type="email" autoComplete="email" required placeholder="you@school.ng" /></Field>
        <Field label="Password" htmlFor="password"><Input id="password" name="password" type="password" autoComplete="current-password" required /></Field>
        {state?.error && <Callout tone="danger">{state.error}</Callout>}
        <button className={buttonClass("primary", "lg", "w-full")} disabled={pending}>{pending && <LoaderCircle className="size-4 animate-spin" />}Sign in</button>
      </form>
      <div className="mt-10">
        <div className="flex items-center gap-3 text-[12px] text-subtle"><span className="h-px flex-1 bg-line" />Explore the demo school as<span className="h-px flex-1 bg-line" /></div>
        <div className="mt-4 flex flex-wrap gap-2">
          {DEMO.map((d) => (
            <button key={d.email} disabled={demoPending} onClick={() => start(async () => { await demoLoginAction(d.email); })} className="rounded-full bg-white px-3.5 py-1.5 text-[13px] font-medium ring-1 ring-line transition hover:bg-ink hover:text-white disabled:opacity-50">
              {d.role}
            </button>
          ))}
        </div>
        <p className="mt-4 text-[12px] text-muted">Demo accounts use the password <code className="rounded bg-line-2 px-1">klas-demo</code>. Each role sees only what it's permitted to.</p>
      </div>
    </>
  );
}
