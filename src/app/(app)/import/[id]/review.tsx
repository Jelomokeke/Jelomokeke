"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CircleCheck, CircleX, Download, FlaskConical, LoaderCircle, TriangleExclamationPoint } from "lucide-react";
import { buttonClass, Callout, Card, CardHeader, Chip, Select } from "@/components/ui";
import { useAction, ConfirmButton } from "@/components/client";
import { commitImportAction, validateImportAction } from "@/server/actions/imports";
import type { ImportRow } from "@/server/db/schema";
import { cn } from "@/lib/utils";

export function ImportReview({ batchId, status, headers, fields, mapping: initial, rows: initialRows, result }: {
  batchId: string; status: string; headers: string[]; fields: { key: string; label: string; required?: boolean; hint?: string }[];
  mapping: Record<string, string>; rows: ImportRow[]; result: { created: number; updated: number; skipped: number; failed: number; testRun?: boolean } | null;
}) {
  const router = useRouter();
  const [mapping, setMapping] = useState(initial);
  const [rows, setRows] = useState(initialRows);
  const [edits, setEdits] = useState<Record<number, { values?: Record<string, string>; action?: ImportRow["action"] }>>({});
  const [filter, setFilter] = useState<"issues" | "all">("issues");
  const [validate, validating] = useAction(validateImportAction, { onSuccess: (r) => { setRows(r.rows); setEdits({}); } });
  const [commit, committing] = useAction(commitImportAction);
  const committed = status === "committed" || status === "partially_committed";
  const validated = rows.some((r) => r.errors.length || r.warnings.length || r.action !== "create") || status === "ready";
  const errs = rows.filter((r) => r.errors.length).length;
  const warns = rows.filter((r) => !r.errors.length && r.warnings.length).length;
  const creating = rows.filter((r) => !r.errors.length && r.action !== "skip").length;
  const shown = rows.filter((r) => filter === "all" || r.errors.length || r.warnings.length);
  const mappedHeaders = fields.map((f) => mapping[f.key]).filter(Boolean) as string[];
  const exceptionCsv = () => {
    const lines = [["Row", ...headers, "Errors", "Warnings"].join(","), ...rows.filter((r) => r.errors.length || r.warnings.length).map((r) => [r.index, ...headers.map((h) => `"${(r.values[h] ?? "").replace(/"/g, '""')}"`), `"${r.errors.join("; ")}"`, `"${r.warnings.join("; ")}"`].join(","))];
    const url = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
    const a = document.createElement("a"); a.href = url; a.download = "import-exceptions.csv"; a.click(); URL.revokeObjectURL(url);
  };
  return (
    <div className="space-y-4">
      {committed && result && <Callout tone="success" title="Import committed">{result.created} created · {result.skipped} skipped. The original file name, mapping and outcome are kept for audit.</Callout>}
      <Card>
        <CardHeader title="1 · Map columns" subtitle="We guessed the mapping from your headers — check it, then validate" />
        <div className="grid gap-3 p-5 sm:grid-cols-2 lg:grid-cols-3">
          {fields.map((f) => (
            <label key={f.key} className="text-[13px]"><span className="font-medium">{f.label}{f.required && <span className="text-owing"> *</span>}</span>{f.hint && <span className="ml-1 text-[11.5px] text-muted">({f.hint})</span>}
              <Select disabled={committed} value={mapping[f.key] ?? ""} onChange={(e) => setMapping({ ...mapping, [f.key]: e.target.value })} className="mt-1"><option value="">— not in file —</option>{headers.map((h) => <option key={h} value={h}>{h}</option>)}</Select></label>
          ))}
        </div>
        {!committed && <div className="flex justify-end px-5 pb-5"><button onClick={() => validate(batchId, mapping, Object.entries(edits).map(([i, e]) => ({ index: Number(i), ...e })))} disabled={validating} className={buttonClass("dark")}>{validating && <LoaderCircle className="size-4 animate-spin" />}{Object.keys(edits).length ? "Re-validate with corrections" : "Validate"}</button></div>}
      </Card>
      {validated && (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line-2 p-5">
            <div className="flex flex-wrap gap-2">
              <Chip tone="paid">{creating} ready</Chip><Chip tone="pending">{warns} with warnings</Chip><Chip tone="owing">{errs} with errors</Chip><Chip>{rows.filter((r) => r.action === "skip" && !r.errors.length).length} skipped by choice</Chip>
            </div>
            <div className="flex items-center gap-2">
              <div className="inline-flex rounded-full bg-line-2 p-1 text-[12.5px]"><button onClick={() => setFilter("issues")} className={cn("rounded-full px-3 py-1", filter === "issues" && "bg-white shadow-card")}>Issues</button><button onClick={() => setFilter("all")} className={cn("rounded-full px-3 py-1", filter === "all" && "bg-white shadow-card")}>All rows</button></div>
              {(errs > 0 || warns > 0) && <button onClick={exceptionCsv} className={buttonClass("secondary", "sm")}><Download className="size-3.5" />Exception report</button>}
            </div>
          </div>
          <div className="max-h-[520px] overflow-auto scrollbar-thin">
            <table className="w-full text-[12.5px]">
              <thead className="sticky top-0 bg-white"><tr className="text-left text-muted"><th className="px-3 py-2 font-medium">Row</th>{mappedHeaders.map((h) => <th key={h} className="whitespace-nowrap px-3 py-2 font-medium">{h}</th>)}<th className="px-3 py-2 font-medium">Issues</th><th className="px-3 py-2 font-medium">Action</th></tr></thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.index} className={cn("border-t border-line-2 align-top", r.errors.length ? "bg-owing-soft/40" : r.warnings.length ? "bg-pending-soft/40" : "")}>
                    <td className="px-3 py-2 text-muted">{r.index}</td>
                    {mappedHeaders.map((h) => (
                      <td key={h} className="px-1 py-1">
                        {committed ? <span className="px-2">{r.values[h]}</span> : <input value={edits[r.index]?.values?.[h] ?? r.values[h] ?? ""} onChange={(e) => setEdits({ ...edits, [r.index]: { ...edits[r.index], values: { ...edits[r.index]?.values, [h]: e.target.value } } })} className="h-8 w-full min-w-[90px] rounded-lg border border-transparent bg-transparent px-2 hover:border-line focus:border-cobalt-400 focus:bg-white focus:outline-none" aria-label={`Row ${r.index} ${h}`} />}
                      </td>
                    ))}
                    <td className="min-w-[240px] px-3 py-2">
                      {r.errors.map((e) => <div key={e} className="flex gap-1 text-owing-ink"><CircleX className="mt-0.5 size-3.5 shrink-0" />{e}</div>)}
                      {r.warnings.map((e) => <div key={e} className="flex gap-1 text-pending-ink"><TriangleExclamationPoint className="mt-0.5 size-3.5 shrink-0" />{e}</div>)}
                      {!r.errors.length && !r.warnings.length && <span className="flex items-center gap-1 text-paid-ink"><CircleCheck className="size-3.5" />OK</span>}
                    </td>
                    <td className="px-3 py-2">{!committed && !r.errors.length && (
                      <Select value={edits[r.index]?.action ?? r.action} onChange={(e) => setEdits({ ...edits, [r.index]: { ...edits[r.index], action: e.target.value as ImportRow["action"] } })} className="h-8 w-28 text-[12px]" aria-label={`Row ${r.index} action`}>
                        <option value="create">Create</option><option value="skip">Skip</option>
                      </Select>)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!committed && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line-2 p-5">
              <p className="text-[12.5px] text-muted">Rows with errors are never imported. Possible duplicates default to “Skip” — change to “Create” only if they're genuinely different students.</p>
              <div className="flex gap-2">
                <button disabled={committing || status !== "ready" || Object.keys(edits).length > 0} onClick={() => commit(batchId, true)} className={buttonClass("secondary")}><FlaskConical className="size-4" />Test run</button>
                <ConfirmButton variant="primary" label={`Import ${creating} row(s)`} title="Commit this import?" confirmLabel="Commit import"
                  body={`${creating} records will be created; ${rows.length - creating} rows are skipped. This is recorded against your name with the original file.`}
                  action={() => commitImportAction(batchId, false)} onDone={() => router.refresh()} />
              </div>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
