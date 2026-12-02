import { NextResponse } from "next/server";
import { sqlite } from "@/server/db";

export const dynamic = "force-dynamic";

export function GET() {
  const ok = sqlite.prepare("select 1 as ok").get() as { ok: number };
  return NextResponse.json({ status: ok.ok === 1 ? "ok" : "degraded", version: "1.0.0", time: new Date().toISOString() });
}
