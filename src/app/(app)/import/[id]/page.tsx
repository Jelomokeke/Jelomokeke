import { notFound } from "next/navigation";
import { requireCtx } from "@/server/auth";
import { getBatch, IMPORT_FIELDS, type ImportType } from "@/server/services/imports";
import { PageHeader, StatusChip } from "@/components/ui";
import { ImportReview } from "./review";

export default async function ImportBatch({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requireCtx("imports.run");
  const b = getBatch(ctx, id);
  if (!b) notFound();
  return (
    <div className="mx-auto max-w-[1400px]">
      <PageHeader crumbs={[{ label: "Import data", href: "/import" }, { label: b.filename }]} title={<>{b.filename} <StatusChip status={b.status} /></>} subtitle={`${b.rows.length} rows · ${b.type.replace("_", " ")} · uploaded by ${b.uploadedByName}`} />
      <ImportReview batchId={id} status={b.status} headers={b.headers} fields={IMPORT_FIELDS[b.type as ImportType]} mapping={b.mapping} rows={b.rows} result={b.result ?? null} />
    </div>
  );
}
