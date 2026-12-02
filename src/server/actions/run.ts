import "server-only";
import { DomainError } from "@/server/services/core";

export type ActionResult<T = null> = { ok: true; data: T; message?: string } | { ok: false; error: string; code?: string };

/** Run a server action body, converting domain errors into user-facing messages. */
export async function run<T>(fn: () => T | Promise<T>, message?: string | ((data: T) => string)): Promise<ActionResult<T>> {
  try {
    const data = await fn();
    return { ok: true, data, message: typeof message === "function" ? message(data) : message };
  } catch (e) {
    if (e instanceof DomainError) return { ok: false, error: e.message, code: e.code };
    if (e && typeof e === "object" && "digest" in e && String((e as { digest?: string }).digest).startsWith("NEXT_REDIRECT")) throw e;
    console.error(e);
    return { ok: false, error: "Something went wrong. Nothing was saved — please try again." };
  }
}
