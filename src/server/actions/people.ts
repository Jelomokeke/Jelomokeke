"use server";

import { revalidatePath } from "next/cache";
import { actionCtx } from "@/server/auth";
import { run } from "./run";
import * as students from "@/server/services/students";
import * as ops from "@/server/services/operations";
import { db } from "@/server/db";
import type { StudentStatus } from "@/server/db/schema";

export async function checkDuplicateAction(input: { firstName: string; lastName: string; dateOfBirth?: string; guardianPhone?: string }) {
  const ctx = await actionCtx("students.manage");
  if (!input.firstName || !input.lastName) return [];
  return students.findDuplicateStudents(ctx.schoolId, input).map((d) => ({ id: d.student.id, name: `${d.student.firstName} ${d.student.lastName}`, admissionNo: d.student.admissionNo, reasons: d.reasons }));
}

export async function admitStudentAction(input: {
  householdId?: string;
  household?: { name: string; address?: string; guardians: students.GuardianInput[] };
  student: students.StudentInput;
  allowDuplicate: boolean;
}) {
  return run(async () => {
    const ctx = await actionCtx("students.manage");
    return db.transaction((tx) => {
      const hhId = input.householdId ?? students.createHousehold(ctx, input.household!, tx).id;
      return students.createStudent(ctx, hhId, input.student, { allowDuplicate: input.allowDuplicate }, tx);
    });
  }, (r) => `Admitted with admission number ${r.admissionNo}.`);
}

export async function updateStudentAction(id: string, patch: Partial<students.StudentInput>) {
  return run(async () => { students.updateStudent(await actionCtx("students.manage"), id, patch); revalidatePath(`/students/${id}`); return null; }, "Student updated.");
}

export async function changeStatusAction(id: string, status: StudentStatus, reason: string) {
  return run(async () => students.changeStudentStatus(await actionCtx("students.manage"), id, status, reason), "Status updated. Financial history is kept.");
}

export async function addGuardianAction(householdId: string, g: students.GuardianInput) {
  return run(async () => students.addGuardian(await actionCtx("students.manage"), householdId, g), "Guardian added.");
}

export async function updateGuardianAction(id: string, patch: Partial<students.GuardianInput> & { optOutNonEssential?: boolean }) {
  return run(async () => students.updateGuardian(await actionCtx("students.manage"), id, patch), "Guardian updated.");
}

export async function subscribeAction(input: { studentId: string; serviceId: string; termId: string; pickupPoint?: string; prorate?: number }) {
  return run(async () => ops.subscribe(await actionCtx("services.manage"), { ...input, prorateBps: input.prorate !== undefined ? Math.round(input.prorate * 100) : undefined }), "Service added. It will be billed on the next invoice for that term.");
}

export async function endSubscriptionAction(id: string, endDate: string) {
  return run(async () => ops.endSubscription(await actionCtx("services.manage"), id, endDate), "Service ended.");
}
