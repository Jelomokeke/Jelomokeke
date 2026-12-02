"use server";

import { redirect } from "next/navigation";
import { actionCtx } from "@/server/auth";
import { run } from "./run";
import { commitBatch, createBatch, validateBatch, type ImportType } from "@/server/services/imports";
import type { ImportRow } from "@/server/db/schema";

export async function uploadImportAction(_: unknown, form: FormData) {
  const file = form.get("file");
  const type = String(form.get("type")) as ImportType;
  if (!(file instanceof File) || !file.size) return { error: "Choose a file to upload." };
  const r = await run(async () => createBatch(await actionCtx("imports.run"), type, file.name, Buffer.from(await file.arrayBuffer())));
  if (!r.ok) return { error: r.error };
  redirect(`/import/${r.data}`);
}

export async function validateImportAction(batchId: string, mapping: Record<string, string>, edits: { index: number; values?: Record<string, string>; action?: ImportRow["action"] }[] = []) {
  return run(async () => validateBatch(await actionCtx("imports.run"), batchId, mapping, edits));
}

export async function commitImportAction(batchId: string, testRun: boolean) {
  return run(async () => commitBatch(await actionCtx("imports.run"), batchId, { testRun }), (r) => (r.testRun ? `Test run: ${r.created} would be created, ${r.skipped} skipped. Nothing was saved.` : `Imported: ${r.created} created, ${r.skipped} skipped.`));
}
