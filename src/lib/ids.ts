import { randomUUID } from "node:crypto";

/** Non-guessable record identifiers. */
export const newId = () => randomUUID();

export function seq(prefix: string, n: number, width = 5): string {
  return `${prefix}-${String(n).padStart(width, "0")}`;
}
