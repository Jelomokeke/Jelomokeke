import { NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/server/auth";
import { listStudents } from "@/server/services/students";

/** GET /api/v1/students — tenant-scoped, permission-filtered student list (session auth). */
export async function GET(req: NextRequest) {
  const ctx = await getCtx();
  if (!ctx) return NextResponse.json({ error: { code: "unauthenticated", message: "Sign in required" } }, { status: 401 });
  if (!ctx.permissions.has("students.view")) return NextResponse.json({ error: { code: "forbidden", message: "students.view required" } }, { status: 403 });
  const q = req.nextUrl.searchParams;
  const data = listStudents(ctx, { q: q.get("q") ?? undefined, classId: q.get("classId") ?? undefined, status: q.get("status") ?? undefined });
  const fin = ctx.permissions.has("fees.view");
  return NextResponse.json({ data: data.map((s) => ({ id: s.id, admissionNo: s.admissionNo, name: s.name, class: s.className, status: s.status, household: s.householdCode, ...(fin ? { balanceKobo: s.balanceKobo, balanceStatus: s.balanceStatus } : {}) })), meta: { count: data.length, currency: "NGN", amountsIn: "kobo" } });
}
