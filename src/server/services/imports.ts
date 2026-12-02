/**
 * Spreadsheet import with mapping → validation → editable preview → test run → explicit commit.
 * Nothing is silently overwritten: possible duplicates default to "skip" and updates show a diff.
 */
import { and, desc, eq } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { newId } from "@/lib/ids";
import { nowIso, today } from "@/lib/dates";
import { naira, parseNaira } from "@/lib/money";
import { normalizeNgPhone } from "@/lib/utils";
import { parseCsv } from "@/lib/csv";
import type { ImportRow } from "@/server/db/schema";
import { assertCan, audit, DomainError, notify, type Ctx } from "./core";
import { listClasses, getActiveTerm } from "./academic";
import { createHousehold, createStudent, findDuplicateStudents } from "./students";
import { publishInvoices, recomputeInvoice } from "./billing";
import { recordPayment } from "./payments";

export type ImportType = "students" | "opening_balances" | "payments";

export const IMPORT_FIELDS: Record<ImportType, { key: string; label: string; required?: boolean; hint?: string }[]> = {
  students: [
    { key: "admission_no", label: "Admission number", hint: "Leave blank to auto-number" },
    { key: "first_name", label: "First name", required: true },
    { key: "last_name", label: "Last name", required: true },
    { key: "middle_name", label: "Middle name" },
    { key: "gender", label: "Gender" },
    { key: "date_of_birth", label: "Date of birth" },
    { key: "class", label: "Class", required: true, hint: "e.g. Primary 3A, Pry 3, Nursery 1" },
    { key: "guardian_name", label: "Guardian full name", required: true },
    { key: "guardian_phone", label: "Guardian phone", required: true },
    { key: "guardian_email", label: "Guardian email" },
    { key: "relationship", label: "Relationship" },
    { key: "opening_balance", label: "Opening balance (₦)", hint: "Positive = owes; negative = credit" },
  ],
  opening_balances: [
    { key: "admission_no", label: "Admission number", required: true },
    { key: "student_name", label: "Student name", hint: "Used to double-check the match" },
    { key: "total_fees", label: "Total fees (₦)" },
    { key: "amount_paid", label: "Amount paid (₦)" },
    { key: "balance", label: "Balance (₦)", required: true },
  ],
  payments: [
    { key: "admission_no", label: "Admission no. or household code", required: true },
    { key: "amount", label: "Amount (₦)", required: true },
    { key: "date", label: "Payment date", required: true },
    { key: "method", label: "Method" },
    { key: "reference", label: "Bank reference" },
    { key: "payer", label: "Payer name" },
  ],
};

const ALIASES: Record<string, string[]> = {
  admission_no: ["admission", "adm", "admno", "reg", "id", "studentid", "admissionnumber", "householdcode"],
  first_name: ["firstname", "first", "givenname", "forename"],
  last_name: ["lastname", "surname", "familyname", "last"],
  middle_name: ["middlename", "othername", "othernames"],
  gender: ["gender", "sex"],
  date_of_birth: ["dob", "dateofbirth", "birthday", "birthdate"],
  class: ["class", "classname", "grade", "level", "arm"],
  guardian_name: ["guardian", "parent", "parentname", "guardianname", "fathername", "mothername"],
  guardian_phone: ["phone", "parentphone", "guardianphone", "mobile", "tel", "telephone", "contact", "whatsapp"],
  guardian_email: ["email", "parentemail", "guardianemail"],
  relationship: ["relationship", "relation"],
  opening_balance: ["openingbalance", "balance", "outstanding", "owing", "arrears"],
  student_name: ["name", "studentname", "pupil", "fullname"],
  total_fees: ["totalfees", "fees", "total", "billed"],
  amount_paid: ["paid", "amountpaid", "payment"],
  balance: ["balance", "outstanding", "owing"],
  amount: ["amount", "amountpaid", "paid", "credit"],
  date: ["date", "paymentdate", "transactiondate", "valuedate"],
  method: ["method", "channel", "mode", "paymentmethod"],
  reference: ["reference", "ref", "narration", "transactionref"],
  payer: ["payer", "paidby", "depositor", "sender"],
};

const squash = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");

export function suggestMapping(type: ImportType, headers: string[]) {
  const mapping: Record<string, string> = {};
  for (const f of IMPORT_FIELDS[type]) {
    const options = [squash(f.key), squash(f.label), ...(ALIASES[f.key] ?? [])];
    const h = headers.find((x) => options.includes(squash(x))) ?? headers.find((x) => options.some((o) => o.length > 3 && squash(x).includes(o)));
    if (h && !Object.values(mapping).includes(h)) mapping[f.key] = h;
  }
  return mapping;
}

export async function parseUpload(filename: string, bytes: Buffer): Promise<{ headers: string[]; rows: string[][] }> {
  if (bytes.length > 5 * 1024 * 1024) throw new DomainError("File is larger than 5 MB.");
  const lower = filename.toLowerCase();
  let table: string[][];
  if (lower.endsWith(".csv") || lower.endsWith(".txt")) {
    table = parseCsv(bytes.toString("utf8"));
  } else if (lower.endsWith(".xlsx")) {
    if (bytes.subarray(0, 2).toString() !== "PK") throw new DomainError("This doesn't look like a valid .xlsx file.");
    const { readSheet } = await import("read-excel-file/node");
    const sheet = await readSheet(bytes);
    table = sheet.map((r) => r.map((c: unknown) => (c === null || c === undefined ? "" : c instanceof Date ? c.toISOString().slice(0, 10) : String(c))));
  } else if (lower.endsWith(".pdf")) {
    throw new DomainError("Scanned PDFs need assisted extraction and human verification. Export the data to CSV/XLSX, or ask Copilot to help transcribe it.");
  } else throw new DomainError("Upload a .csv or .xlsx file.");
  if (table.length < 2) throw new DomainError("The file has no data rows.");
  if (table.length > 5001) throw new DomainError("Import up to 5,000 rows at a time.");
  const headers = table[0]!.map((h, i) => h.trim() || `Column ${i + 1}`);
  return { headers, rows: table.slice(1).map((r) => headers.map((_, i) => (r[i] ?? "").trim())) };
}

export async function createBatch(ctx: Ctx, type: ImportType, filename: string, bytes: Buffer) {
  assertCan(ctx, "imports.run");
  const { headers, rows } = await parseUpload(filename, bytes);
  const id = newId();
  const mapping = suggestMapping(type, headers);
  const importRows: ImportRow[] = rows.map((r, i) => ({ index: i + 2, values: Object.fromEntries(headers.map((h, j) => [h, r[j] ?? ""])), errors: [], warnings: [], action: "create" }));
  db.insert(schema.importBatches).values({ id, schoolId: ctx.schoolId, type, filename, status: "mapping", headers, mapping, rows: importRows, uploadedBy: ctx.userId, uploadedByName: ctx.userName }).run();
  audit(db, ctx, { action: "import.uploaded", entityType: "import_batch", entityId: id, summary: `Uploaded ${filename} (${rows.length} rows) for ${type.replace("_", " ")} import` });
  return id;
}

function resolveClass(raw: string, classes: ReturnType<typeof listClasses>) {
  const s = raw.toLowerCase().replace(/\s+/g, " ").trim();
  if (!s) return null;
  const exact = classes.find((c) => c.name.toLowerCase() === s);
  if (exact) return exact;
  const m = s.match(/^(creche|crèche|pre-?nursery|playgroup|nursery|nur|kg|primary|pry|pri|p|basic|year|yr)\.?\s*(\d)?\s*([a-z])?$/i);
  if (!m) return null;
  let word = m[1]!.toLowerCase();
  const num = m[2];
  const arm = (m[3] ?? "a").toUpperCase();
  if (["pry", "pri", "p", "basic", "year", "yr"].includes(word)) word = "primary";
  if (word === "nur" || word === "kg") word = "nursery";
  if (word === "crèche" || word === "playgroup") word = "creche";
  if (word.startsWith("pre")) word = "pre-nursery";
  const levelName = num ? `${word} ${num}` : word;
  const candidates = classes.filter((c) => c.levelName.toLowerCase() === levelName);
  return candidates.find((c) => c.arm === arm) ?? candidates[0] ?? null;
}

function get(row: ImportRow, mapping: Record<string, string>, key: string) {
  const h = mapping[key];
  return h ? (row.values[h] ?? "").trim() : "";
}

function normaliseDate(s: string): string | null {
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
  if (m) {
    const y = m[3]!.length === 2 ? `20${m[3]}` : m[3]!;
    return `${y}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}`; // Nigerian DD/MM/YYYY
  }
  return null;
}

export function validateBatch(ctx: Ctx, batchId: string, mapping?: Record<string, string>, edits?: { index: number; values?: Record<string, string>; action?: ImportRow["action"] }[]) {
  assertCan(ctx, "imports.run");
  const batch = db.select().from(schema.importBatches).where(and(eq(schema.importBatches.id, batchId), eq(schema.importBatches.schoolId, ctx.schoolId))).get();
  if (!batch) throw new DomainError("Import not found", "not_found");
  if (batch.status === "committed") throw new DomainError("This import was already committed.");
  const map = mapping ?? batch.mapping;
  const type = batch.type as ImportType;
  const missing = IMPORT_FIELDS[type].filter((f) => f.required && !map[f.key]);
  const classes = listClasses(ctx.schoolId);
  const students = db.select().from(schema.students).where(eq(schema.students.schoolId, ctx.schoolId)).all();
  const households = db.select().from(schema.households).where(eq(schema.households.schoolId, ctx.schoolId)).all();
  const seenInFile = new Map<string, number>();
  const rows = batch.rows.map((r) => {
    const e = edits?.find((x) => x.index === r.index);
    const row: ImportRow = { ...r, values: { ...r.values, ...(e?.values ?? {}) }, errors: [], warnings: [], duplicateOf: null };
    const userAction = e?.action ?? (r.action !== "create" ? r.action : undefined);
    if (missing.length) { row.errors.push(`Map required column(s): ${missing.map((m) => m.label).join(", ")}`); return row; }
    if (type === "students") {
      const first = get(row, map, "first_name"), last = get(row, map, "last_name");
      if (!first) row.errors.push("First name missing");
      if (!last) row.errors.push("Last name missing");
      const cls = resolveClass(get(row, map, "class"), classes);
      if (!get(row, map, "class")) row.errors.push("Class missing");
      else if (!cls) row.errors.push(`Unrecognised class “${get(row, map, "class")}”`);
      const phone = get(row, map, "guardian_phone");
      if (!phone) row.errors.push("Guardian phone missing");
      else if (!normalizeNgPhone(phone)) row.errors.push(`Invalid Nigerian phone “${phone}”`);
      if (!get(row, map, "guardian_name")) row.errors.push("Guardian name missing");
      const dobRaw = get(row, map, "date_of_birth");
      if (dobRaw && !normaliseDate(dobRaw)) row.warnings.push(`Couldn't read date of birth “${dobRaw}” — it will be left blank`);
      const ob = get(row, map, "opening_balance");
      if (ob && parseNaira(ob) === null) row.errors.push(`Invalid amount “${ob}”`);
      const key = `${first}|${last}|${normalizeNgPhone(phone)}`.toLowerCase();
      if (seenInFile.has(key)) row.errors.push(`Duplicate of row ${seenInFile.get(key)} in this file`);
      else seenInFile.set(key, row.index);
      if (first && last) {
        const dups = findDuplicateStudents(ctx.schoolId, { firstName: first, lastName: last, dateOfBirth: normaliseDate(dobRaw), admissionNo: get(row, map, "admission_no") || null, guardianPhone: phone });
        if (dups.length) {
          row.duplicateOf = dups[0]!.student.id;
          row.warnings.push(`Possible match: ${dups[0]!.student.firstName} ${dups[0]!.student.lastName} (${dups[0]!.student.admissionNo}) — ${dups[0]!.reasons.join(", ")}`);
        }
      }
      row.action = row.errors.length ? "skip" : userAction ?? (row.duplicateOf ? "skip" : "create");
      if (row.action === "update" && !row.duplicateOf) row.action = "create";
    } else if (type === "opening_balances") {
      const adm = get(row, map, "admission_no");
      const st = students.find((s) => s.admissionNo.toLowerCase() === adm.toLowerCase());
      if (!st) row.errors.push(`No student with admission number “${adm}”`);
      const name = get(row, map, "student_name");
      if (st && name && !name.toLowerCase().includes(st.lastName.toLowerCase())) row.warnings.push(`Name “${name}” doesn't match ${st.firstName} ${st.lastName}`);
      const bal = parseNaira(get(row, map, "balance"));
      if (bal === null) row.errors.push("Invalid balance");
      const tot = get(row, map, "total_fees") ? parseNaira(get(row, map, "total_fees")) : null;
      const paid = get(row, map, "amount_paid") ? parseNaira(get(row, map, "amount_paid")) : null;
      if (tot !== null && paid !== null && bal !== null && tot - paid !== bal) row.errors.push(`Totals don't reconcile: ${naira(tot)} − ${naira(paid)} ≠ ${naira(bal)}`);
      if (st) {
        const existing = db.select().from(schema.invoices).where(and(eq(schema.invoices.studentId, st.id), eq(schema.invoices.kind, "opening_balance"))).get();
        if (existing) row.errors.push("Opening balance already imported for this student");
        row.duplicateOf = st.id;
      }
      row.action = row.errors.length ? "skip" : userAction ?? "create";
    } else {
      const key = get(row, map, "admission_no");
      const st = students.find((s) => s.admissionNo.toLowerCase() === key.toLowerCase());
      const hh = st ? households.find((h) => h.id === st.householdId) : households.find((h) => h.code.toLowerCase() === key.toLowerCase());
      if (!hh) row.errors.push(`No student or household matches “${key}”`);
      const amt = parseNaira(get(row, map, "amount"));
      if (amt === null || amt <= 0) row.errors.push("Invalid amount");
      const d = normaliseDate(get(row, map, "date"));
      if (!d) row.errors.push(`Invalid date “${get(row, map, "date")}”`);
      else if (d > today()) row.errors.push("Date is in the future");
      const ref = get(row, map, "reference");
      if (ref) {
        const dupRef = db.select().from(schema.payments).where(and(eq(schema.payments.schoolId, ctx.schoolId), eq(schema.payments.reference, ref))).get();
        if (dupRef) row.errors.push(`Reference already recorded on ${dupRef.receiptNo}`);
        const k = `ref:${ref}`;
        if (seenInFile.has(k)) row.errors.push(`Same reference as row ${seenInFile.get(k)}`);
        else seenInFile.set(k, row.index);
      }
      row.duplicateOf = hh?.id ?? null;
      row.action = row.errors.length ? "skip" : userAction ?? "create";
    }
    return row;
  });
  const status = missing.length ? "mapping" : "ready";
  db.update(schema.importBatches).set({ mapping: map, rows, status }).where(eq(schema.importBatches.id, batchId)).run();
  return { rows, status };
}

class TestRunRollback extends Error {}

export function commitBatch(ctx: Ctx, batchId: string, opts: { testRun: boolean }) {
  assertCan(ctx, "imports.run");
  const batch = db.select().from(schema.importBatches).where(and(eq(schema.importBatches.id, batchId), eq(schema.importBatches.schoolId, ctx.schoolId))).get();
  if (!batch) throw new DomainError("Import not found", "not_found");
  if (batch.status !== "ready") throw new DomainError("Validate the import before committing.");
  const map = batch.mapping;
  const classes = listClasses(ctx.schoolId);
  const term = getActiveTerm(ctx.schoolId);
  const result = { created: 0, updated: 0, skipped: 0, failed: 0, testRun: opts.testRun };
  const perRow: { index: number; outcome: string }[] = [];

  const work = () => {
    const toPublish: string[] = [];
    const phoneToHousehold = new Map<string, string>();
    for (const g of db.select().from(schema.guardians).where(eq(schema.guardians.schoolId, ctx.schoolId)).all()) if (g.phone) phoneToHousehold.set(g.phone, g.householdId);
    for (const row of batch.rows) {
      if (row.action === "skip" || row.errors.length) { result.skipped++; continue; }
      if (batch.type === "students") {
        const phone = normalizeNgPhone(get(row, map, "guardian_phone"))!;
        const [gFirst, ...gRest] = get(row, map, "guardian_name").split(/\s+/);
        const gLast = gRest.join(" ") || get(row, map, "last_name");
        let hhId = phoneToHousehold.get(phone);
        if (!hhId) {
          hhId = createHousehold(ctx, { name: `${gLast} Family`, guardians: [{ firstName: gFirst!, lastName: gLast, relationship: get(row, map, "relationship") || "Parent", phone, email: get(row, map, "guardian_email") || undefined, isBillingContact: true }] }).id;
          phoneToHousehold.set(phone, hhId);
        }
        const cls = resolveClass(get(row, map, "class"), classes)!;
        const g = get(row, map, "gender").toLowerCase();
        const { id } = createStudent(ctx, hhId, {
          firstName: get(row, map, "first_name"), lastName: get(row, map, "last_name"), middleName: get(row, map, "middle_name") || undefined,
          gender: g.startsWith("f") ? "female" : g.startsWith("m") ? "male" : "unspecified", dateOfBirth: normaliseDate(get(row, map, "date_of_birth")) ?? undefined,
          classId: cls.id, admissionNo: get(row, map, "admission_no") || undefined,
        }, { allowDuplicate: true });
        const ob = parseNaira(get(row, map, "opening_balance"));
        if (ob && term) toPublish.push(...openingBalance(ctx, id, hhId, term.id, ob, batch.filename));
        result.created++;
      } else if (batch.type === "opening_balances") {
        const st = db.select().from(schema.students).where(eq(schema.students.id, row.duplicateOf!)).get()!;
        const bal = parseNaira(get(row, map, "balance"))!;
        if (bal !== 0 && term) toPublish.push(...openingBalance(ctx, st.id, st.householdId, term.id, bal, batch.filename));
        result.created++;
      } else {
        const m = get(row, map, "method").toLowerCase();
        recordPayment(ctx, {
          householdId: row.duplicateOf!, amountKobo: parseNaira(get(row, map, "amount"))!, transactionDate: normaliseDate(get(row, map, "date"))!,
          method: m.includes("cash") ? "cash" : m.includes("pos") ? "pos" : m.includes("cheque") ? "cheque" : "bank_transfer",
          reference: get(row, map, "reference") || null, payerName: get(row, map, "payer") || null, source: "import", idempotencyKey: `import:${batchId}:${row.index}`,
        });
        result.created++;
      }
      perRow.push({ index: row.index, outcome: "created" });
    }
    if (toPublish.length) publishInvoices(ctx, toPublish);
    if (opts.testRun) throw new TestRunRollback();
  };

  try {
    // better-sqlite3 transactions are synchronous; nested service transactions become savepoints.
    db.transaction(() => work());
  } catch (e) {
    if (!(e instanceof TestRunRollback)) {
      db.update(schema.importBatches).set({ status: "failed", result: { ...result, failed: 1 } }).where(eq(schema.importBatches.id, batchId)).run();
      throw e;
    }
  }
  if (!opts.testRun) {
    db.update(schema.importBatches).set({ status: result.skipped ? "partially_committed" : "committed", result, committedAt: nowIso() }).where(eq(schema.importBatches.id, batchId)).run();
    audit(db, ctx, { action: "import.committed", entityType: "import_batch", entityId: batchId, summary: `Imported ${batch.filename}: ${result.created} created, ${result.skipped} skipped` });
    notify(db, ctx.schoolId, { roles: ["proprietor", "bursar", "administrator"], type: "import", severity: "success", title: `Import complete: ${batch.filename}`, body: `${result.created} created, ${result.skipped} skipped.`, link: `/import/${batchId}` });
  } else {
    db.update(schema.importBatches).set({ result }).where(eq(schema.importBatches.id, batchId)).run();
  }
  return result;
}

function openingBalance(ctx: Ctx, studentId: string, householdId: string, termId: string, kobo: number, filename: string): string[] {
  if (kobo > 0) {
    const id = newId();
    db.insert(schema.invoices).values({ id, schoolId: ctx.schoolId, studentId, householdId, termId, kind: "opening_balance", status: "draft", dueDate: today(), createdBy: ctx.userId }).run();
    db.insert(schema.invoiceLines).values({ id: newId(), schoolId: ctx.schoolId, invoiceId: id, kind: "opening_balance", description: `Opening balance (imported from ${filename})`, quantity: 1, unitKobo: kobo, amountKobo: kobo, netKobo: kobo, priority: 1 }).run();
    recomputeInvoice(db, id);
    return [id];
  }
  db.insert(schema.credits).values({ id: newId(), schoolId: ctx.schoolId, householdId, studentId, sourceType: "import", sourceTermId: termId, sourceRef: filename, amountKobo: -kobo, reason: "Opening credit balance (import)", createdBy: ctx.userId }).run();
  return [];
}

export function listBatches(ctx: Ctx) {
  assertCan(ctx, "imports.run");
  return db.select().from(schema.importBatches).where(eq(schema.importBatches.schoolId, ctx.schoolId)).orderBy(desc(schema.importBatches.createdAt)).all();
}

export function getBatch(ctx: Ctx, id: string) {
  assertCan(ctx, "imports.run");
  return db.select().from(schema.importBatches).where(and(eq(schema.importBatches.id, id), eq(schema.importBatches.schoolId, ctx.schoolId))).get() ?? null;
}
