import { NextResponse } from "next/server";
import { getCtx } from "@/server/auth";
import { IMPORT_FIELDS, type ImportType } from "@/server/services/imports";
import { toCsv } from "@/lib/csv";

const SAMPLES: Record<ImportType, string[][]> = {
  students: [["", "Chiamaka", "Obi", "", "F", "14/03/2019", "Primary 1A", "Ngozi Obi", "0803 123 4567", "ngozi@example.com", "Mother", "45000"]],
  opening_balances: [["BFA-0001", "Chidera Okafor", "650000", "500000", "150000"]],
  payments: [["HH-0001", "250000", "02/12/2026", "Bank transfer", "TRF/20261202/123456", "Mrs Okafor"]],
};

export async function GET(_: Request, { params }: { params: Promise<{ type: string }> }) {
  const { type } = await params;
  if (!(await getCtx())) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  if (!(type in IMPORT_FIELDS)) return NextResponse.json({ error: "unknown" }, { status: 404 });
  const t = type as ImportType;
  return new NextResponse(toCsv(IMPORT_FIELDS[t].map((f) => f.label), SAMPLES[t]), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="klas-${t}-template.csv"` } });
}
