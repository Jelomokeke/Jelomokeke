"use server";

import { actionCtx } from "@/server/auth";
import { run } from "./run";
import * as admin from "@/server/services/admin";
import { hashPassword } from "@/server/password";
import type { Role, SchoolSettings } from "@/server/db/schema";
import { parseNaira } from "@/lib/money";
import { randomBytes } from "node:crypto";

export async function saveProfileAction(patch: Parameters<typeof admin.updateSchoolProfile>[1]) {
  return run(async () => admin.updateSchoolProfile(await actionCtx("settings.manage"), patch), "School profile saved.");
}

export async function saveSettingsAction(input: Partial<Omit<SchoolSettings, "expenseApprovalThresholdKobo" | "discountApprovalThresholdKobo">> & { expenseThreshold?: string; discountThreshold?: string }) {
  return run(async () => {
    const { expenseThreshold, discountThreshold, ...rest } = input;
    const patch: Partial<SchoolSettings> = { ...rest };
    if (expenseThreshold !== undefined) patch.expenseApprovalThresholdKobo = parseNaira(expenseThreshold) ?? 0;
    if (discountThreshold !== undefined) patch.discountApprovalThresholdKobo = parseNaira(discountThreshold) ?? 0;
    return admin.updateSchoolSettings(await actionCtx("settings.manage"), patch);
  }, "Settings saved.");
}

export async function saveTermAction(input: { id?: string; sessionId: string; number: number; name: string; startDate: string; endDate: string; feeDueDate: string }) {
  return run(async () => { const { id, ...rest } = input; return admin.saveTerm(await actionCtx("settings.manage"), rest, id); }, "Term saved.");
}

export async function createSessionAction(input: { name: string; startDate: string; endDate: string; terms: { name: string; startDate: string; endDate: string; feeDueDate: string }[] }) {
  return run(async () => admin.createSession(await actionCtx("settings.manage"), input), "Session created with its terms.");
}

export async function saveClassAction(input: { id?: string; levelId: string; arm: string; teacherName?: string; capacity?: number }) {
  return run(async () => { const { id, ...rest } = input; return admin.saveClass(await actionCtx("settings.manage"), rest, id); }, "Class saved.");
}

export async function setPromotionAction(levelId: string, nextLevelId: string | null) {
  return run(async () => admin.setPromotion(await actionCtx("settings.manage"), levelId, nextLevelId), "Promotion map updated.");
}

export async function updateMemberAction(membershipId: string, roles: Role[], assignedClassIds: string[], status: "active" | "suspended") {
  return run(async () => admin.updateMemberRoles(await actionCtx("users.manage"), membershipId, roles, assignedClassIds, status), "Access updated. It takes effect on the user's next request.");
}

export async function inviteMemberAction(input: { name: string; email: string; roles: Role[]; title?: string }) {
  return run(async () => {
    const temp = randomBytes(6).toString("base64url");
    admin.inviteMember(await actionCtx("users.manage"), { ...input, passwordHash: hashPassword(temp) });
    return temp;
  }, "Invitation created. Share the temporary password securely; the user should change it at first sign-in.");
}
