import "server-only";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { newId } from "@/lib/ids";
import { DomainError } from "@/server/services/core";

const ALLOWED = new Map([
  ["application/pdf", ".pdf"], ["image/jpeg", ".jpg"], ["image/png", ".png"], ["image/webp", ".webp"],
]);
const MAX = 5 * 1024 * 1024;
// Serverless hosts only allow writes under /tmp (demo mode); otherwise keep files beside the database.
const ROOT = process.env.VERCEL ? path.join(os.tmpdir(), "klas-uploads") : path.join(process.cwd(), "data", "uploads");

/**
 * Local object storage for evidence attachments (swap for S3/GCS in production — see docs).
 * Files are stored under a random name per tenant and served only through an authorised route.
 */
export async function saveUpload(schoolId: string, kind: string, file: File) {
  if (file.size > MAX) throw new DomainError("Attachments must be 5 MB or smaller.");
  const ext = ALLOWED.get(file.type);
  if (!ext) throw new DomainError("Attach a PDF or an image (JPG, PNG, WebP).");
  const bytes = Buffer.from(await file.arrayBuffer());
  const magicOk = ext === ".pdf" ? bytes.subarray(0, 4).toString() === "%PDF" : ext === ".png" ? bytes[0] === 0x89 : ext === ".jpg" ? bytes[0] === 0xff && bytes[1] === 0xd8 : true;
  if (!magicOk) throw new DomainError("The file content doesn't match its type.");
  const dir = path.join(ROOT, schoolId, kind);
  await fs.mkdir(dir, { recursive: true });
  const stored = `${newId()}${ext}`;
  await fs.writeFile(path.join(dir, stored), bytes);
  return { name: file.name.slice(0, 120), path: `${schoolId}/${kind}/${stored}` };
}

export function uploadAbsPath(rel: string) {
  const base = ROOT;
  const p = path.normalize(path.join(base, rel));
  if (!p.startsWith(base + path.sep)) throw new DomainError("Invalid path");
  return p;
}
