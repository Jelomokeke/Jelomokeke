"use client";

import { useActionState } from "react";
import { LoaderCircle } from "lucide-react";
import { signupAction } from "@/server/actions/onboarding";
import { buttonClass, Callout, Field, Input, Select } from "@/components/ui";

const STATES = ["Abia", "Abuja (FCT)", "Adamawa", "Akwa Ibom", "Anambra", "Bauchi", "Bayelsa", "Benue", "Borno", "Cross River", "Delta", "Ebonyi", "Edo", "Ekiti", "Enugu", "Gombe", "Imo", "Jigawa", "Kaduna", "Kano", "Katsina", "Kebbi", "Kogi", "Kwara", "Lagos", "Nasarawa", "Niger", "Ogun", "Ondo", "Osun", "Oyo", "Plateau", "Rivers", "Sokoto", "Taraba", "Yobe", "Zamfara"];

export function SignupForm() {
  const [state, action, pending] = useActionState(signupAction, null as { error?: string } | null);
  return (
    <form action={action} className="mt-6 grid gap-4 sm:grid-cols-2">
      <Field label="School name" className="sm:col-span-2" required><Input name="schoolName" required placeholder="e.g. Rainbow Kiddies Academy" /></Field>
      <Field label="Your name" required><Input name="ownerName" required /></Field>
      <Field label="State"><Select name="state" defaultValue="Lagos">{STATES.map((s) => <option key={s}>{s}</option>)}</Select></Field>
      <Field label="Email" required><Input name="email" type="email" required autoComplete="email" /></Field>
      <Field label="Phone"><Input name="phone" inputMode="tel" /></Field>
      <Field label="Password" hint="At least 10 characters" className="sm:col-span-2" required><Input name="password" type="password" required minLength={10} autoComplete="new-password" /></Field>
      {state?.error && <Callout tone="danger" className="sm:col-span-2">{state.error}</Callout>}
      <button className={buttonClass("primary", "lg", "sm:col-span-2")} disabled={pending}>{pending && <LoaderCircle className="size-4 animate-spin" />}Create school workspace</button>
    </form>
  );
}
