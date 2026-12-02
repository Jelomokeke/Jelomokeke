import fs from "node:fs/promises";
import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { getCtx } from "@/server/auth";
import { db, schema } from "@/server/db";
import { uploadAbsPath } from "@/server/uploads";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await getCtx();
  if (!ctx) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  if (!ctx.permissions.has("expenses.view")) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const e = db.select().from(schema.expenses).where(and(eq(schema.expenses.id, id), eq(schema.expenses.schoolId, ctx.schoolId))).get();
  if (!e?.attachmentPath || !e.attachmentPath.startsWith(ctx.schoolId + "/")) return NextResponse.json({ error: "not found" }, { status: 404 });
  const bytes = await fs.readFile(uploadAbsPath(e.attachmentPath)).catch(() => null);
  if (!bytes) return NextResponse.json({ error: "not found" }, { status: 404 });
  const type = e.attachmentPath.endsWith(".pdf") ? "application/pdf" : e.attachmentPath.endsWith(".png") ? "image/png" : e.attachmentPath.endsWith(".webp") ? "image/webp" : "image/jpeg";
  return new NextResponse(new Uint8Array(bytes), { headers: { "Content-Type": type, "Content-Disposition": `inline; filename="${(e.attachmentName ?? "attachment").replace(/"/g, "")}"`, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
}
