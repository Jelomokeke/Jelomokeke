"use server";

import { redirect } from "next/navigation";
import { actionCtx, rateLimit, startSession } from "@/server/auth";
import { hashPassword } from "@/server/password";
import { activateFirstTerm, provisionSchool } from "@/server/services/onboarding";
import { DomainError } from "@/server/services/core";
import { run } from "./run";
import { headers } from "next/headers";
import { DEMO_MODE } from "@/server/db";

export async function signupAction(_: unknown, form: FormData) {
  if (DEMO_MODE) return { error: "Sign-up is turned off on the hosted demo, which resets regularly. Explore Brightfield Academy with a demo role instead, or run Klas on your own server to create a school." };
  const ip = (await headers()).get("x-forwarded-for") ?? "local";
  if (!rateLimit(`signup:${ip}`, 5, 3600_000)) return { error: "Too many sign-ups from this network. Try again later." };
  const password = String(form.get("password") ?? "");
  if (password.length < 10) return { error: "Use a password of at least 10 characters." };
  try {
    const r = provisionSchool({ schoolName: String(form.get("schoolName") ?? "").trim(), ownerName: String(form.get("ownerName") ?? "").trim(), email: String(form.get("email") ?? ""), phone: String(form.get("phone") ?? "") || undefined, state: String(form.get("state") ?? "Lagos"), passwordHash: hashPassword(password) });
    await startSession(r.userId, r.schoolId);
  } catch (e) {
    return { error: e instanceof DomainError ? e.message : "Couldn't create the account." };
  }
  redirect("/");
}

export async function activateTermAction(termId: string) {
  return run(async () => activateFirstTerm(await actionCtx("settings.manage"), termId), "Term activated — you can now generate invoices.");
}
