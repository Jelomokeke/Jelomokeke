import { requireCtx } from "@/server/auth";
import { listBatches } from "@/server/services/imports";
import { Card, CardHeader, PageHeader, StatusChip, Table, Td, Th, Tr } from "@/components/ui";
import { fmtDateTime } from "@/lib/dates";
import { UploadForm } from "./upload";

export const metadata = { title: "Import data" };

export default async function ImportPage() {
  const ctx = await requireCtx("imports.run");
  const batches = listBatches(ctx);
  return (
    <div className="mx-auto max-w-[1200px]">
      <PageHeader crumbs={[{ label: "Insight & admin" }, { label: "Import data" }]} title="Import from spreadsheets" subtitle="Bring in students, opening balances or historical payments from Excel or CSV. You map columns, fix errors in the preview, do a test run, then commit — nothing is silently overwritten." />
      <UploadForm />
      <Card className="mt-4">
        <CardHeader title="Import history" subtitle="Every batch keeps its file name, uploader, mapping and outcome" />
        <Table className="mt-3">
          <thead><tr><Th>File</Th><Th>Type</Th><Th>Rows</Th><Th>Status</Th><Th>Result</Th><Th>Uploaded</Th></tr></thead>
          <tbody>{batches.map((b) => <Tr key={b.id} href={`/import/${b.id}`}><Td className="font-medium">{b.filename}</Td><Td className="capitalize">{b.type.replace("_", " ")}</Td><Td>{b.rows.length}</Td><Td><StatusChip status={b.status} /></Td><Td className="text-muted">{b.result ? `${b.result.created} created · ${b.result.skipped} skipped${b.result.testRun ? " (test)" : ""}` : "—"}</Td><Td className="text-muted">{b.uploadedByName} · {fmtDateTime(b.createdAt)}</Td></Tr>)}
            {!batches.length && <Tr><Td colSpan={6} className="py-8 text-center text-muted">No imports yet.</Td></Tr>}</tbody>
        </Table>
      </Card>
    </div>
  );
}
