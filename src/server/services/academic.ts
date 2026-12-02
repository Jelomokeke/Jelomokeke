import { and, asc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { DomainError, type Tx } from "./core";

export type TermRow = typeof schema.terms.$inferSelect & { sessionName: string; label: string };

export function listTerms(schoolId: string, tx: Tx = db): TermRow[] {
  const sessions = tx.select().from(schema.academicSessions).where(eq(schema.academicSessions.schoolId, schoolId)).all();
  const byId = new Map(sessions.map((s) => [s.id, s]));
  return tx
    .select()
    .from(schema.terms)
    .where(eq(schema.terms.schoolId, schoolId))
    .orderBy(asc(schema.terms.startDate))
    .all()
    .map((t) => {
      const sessionName = byId.get(t.sessionId)?.name ?? "";
      return { ...t, sessionName, label: `${t.name} · ${sessionName}` };
    });
}

export function getTerm(schoolId: string, termId: string, tx: Tx = db): TermRow {
  const t = listTerms(schoolId, tx).find((x) => x.id === termId);
  if (!t) throw new DomainError("Term not found", "not_found");
  return t;
}

/** The active term; falls back to the most recent non-draft term. */
export function getActiveTerm(schoolId: string, tx: Tx = db): TermRow | null {
  const all = listTerms(schoolId, tx);
  return all.find((t) => t.status === "active") ?? [...all].reverse().find((t) => t.status !== "draft" && t.status !== "upcoming") ?? all[0] ?? null;
}

export function previousTerm(schoolId: string, termId: string, tx: Tx = db): TermRow | null {
  const all = listTerms(schoolId, tx);
  const i = all.findIndex((t) => t.id === termId);
  return i > 0 ? all[i - 1]! : null;
}

export function nextTerm(schoolId: string, termId: string, tx: Tx = db): TermRow | null {
  const all = listTerms(schoolId, tx);
  const i = all.findIndex((t) => t.id === termId);
  return i >= 0 && i < all.length - 1 ? all[i + 1]! : null;
}

export type ClassRow = typeof schema.classes.$inferSelect & {
  levelName: string;
  levelOrder: number;
  section: "creche" | "nursery" | "primary";
};

export function listLevels(schoolId: string, tx: Tx = db) {
  return tx.select().from(schema.classLevels).where(eq(schema.classLevels.schoolId, schoolId)).orderBy(asc(schema.classLevels.order)).all();
}

export function listClasses(schoolId: string, tx: Tx = db, opts: { ids?: string[] } = {}): ClassRow[] {
  const levels = new Map(listLevels(schoolId, tx).map((l) => [l.id, l]));
  const where = opts.ids
    ? and(eq(schema.classes.schoolId, schoolId), inArray(schema.classes.id, opts.ids.length ? opts.ids : ["-"]))
    : eq(schema.classes.schoolId, schoolId);
  return tx
    .select()
    .from(schema.classes)
    .where(where)
    .all()
    .map((c) => {
      const l = levels.get(c.levelId);
      return { ...c, levelName: l?.name ?? "", levelOrder: l?.order ?? 0, section: l?.section ?? "primary" };
    })
    .sort((a, b) => a.levelOrder - b.levelOrder || a.arm.localeCompare(b.arm));
}

export function classMap(schoolId: string, tx: Tx = db) {
  return new Map(listClasses(schoolId, tx).map((c) => [c.id, c]));
}

/** "Primary 3" + "A" → "Primary 3A"; single-arm non-numbered levels keep their name ("Creche"). */
export function className(levelName: string, arm: string, armCount: number) {
  if (/\d$/.test(levelName)) return `${levelName}${arm}`;
  return armCount > 1 ? `${levelName} ${arm}` : levelName;
}
