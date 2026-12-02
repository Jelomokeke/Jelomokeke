import "server-only";
/**
 * Optional natural-language layer for Klas Copilot, enabled when ANTHROPIC_API_KEY is set.
 * Claude only chooses which deterministic tool to run and phrases the answer from the tool output.
 * It never computes figures; if the API is unavailable Copilot falls back to the intent engine.
 */
import Anthropic from "@anthropic-ai/sdk";
import type { Ctx } from "./core";
import { askDeterministic, TOOL_DESCRIPTIONS, TOOLS, type CopilotAnswer, type ToolName } from "./copilot";

const MODEL = "claude-opus-5-5";

const SYSTEM = `You are Klas Copilot, the finance assistant inside Klas, a school finance platform for Nigerian creche, nursery and primary schools.
Rules you must follow:
- Every figure you state must come verbatim from a tool result. Never calculate, estimate or invent numbers. If a tool did not return a figure, say it isn't available.
- Call the single most relevant tool (occasionally two) with the user's question, then answer in 2–4 short sentences of plain English for a busy proprietor or bursar. Amounts are in Naira (₦).
- If a tool result says access is denied, tell the user plainly and do not try another tool to get the same data.
- Mention data-quality notes or assumptions the tool returned, and label forecasts and recommendations as such.
- You cannot send messages or change records. For reminders, say that a draft is ready and the user must confirm it below.
- Do not use markdown headings or tables; the app renders the tool's tables itself.`;

export function llmEnabled() {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

export async function askWithClaude(ctx: Ctx, question: string, history: { role: "user" | "assistant"; content: string }[] = []): Promise<CopilotAnswer> {
  const fallback = () => askDeterministic(ctx, question);
  if (!llmEnabled()) return fallback();
  const client = new Anthropic();
  const tools: Anthropic.Beta.BetaTool[] = (Object.keys(TOOLS) as ToolName[]).map((name) => ({
    name,
    description: TOOL_DESCRIPTIONS[name],
    strict: true,
    input_schema: {
      type: "object",
      properties: { question: { type: "string", description: "The user's question, verbatim or lightly rephrased." } },
      required: ["question"],
      additionalProperties: false,
    },
  }));
  const messages: Anthropic.Beta.BetaMessageParam[] = [
    ...history.slice(-6).map((h) => ({ role: h.role, content: h.content })),
    { role: "user", content: question },
  ];
  let last: CopilotAnswer | null = null;
  try {
    for (let i = 0; i < 4; i++) {
      const res = await client.beta.messages.create({
        model: MODEL,
        max_tokens: 16000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort: "low" },
        system: SYSTEM,
        tools,
        messages,
      });
      if (res.stop_reason === "refusal") return fallback();
      if (res.stop_reason === "tool_use") {
        messages.push({ role: "assistant", content: res.content });
        const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
        for (const block of res.content) {
          if (block.type !== "tool_use") continue;
          const name = block.name as ToolName;
          const input = block.input as { question?: unknown };
          if (!(name in TOOLS) || typeof input?.question !== "string") {
            results.push({ type: "tool_result", tool_use_id: block.id, is_error: true, content: "Unknown tool or invalid input." });
            continue;
          }
          const ans = (TOOLS[name] as (c: Ctx, q: string) => CopilotAnswer)(ctx, input.question);
          last = ans;
          results.push({ type: "tool_result", tool_use_id: block.id, content: JSON.stringify(summarise(ans)) });
        }
        messages.push({ role: "user", content: results });
        continue;
      }
      const text = res.content.filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text").map((b) => b.text).join("\n").trim();
      if (!last) return { ...fallback(), text: text || fallback().text, engine: "claude" };
      return { ...last, text: text || last.text, engine: "claude" };
    }
    return last ?? fallback();
  } catch (e) {
    console.error("Copilot LLM error; using deterministic engine", e instanceof Anthropic.APIError ? `${e.status} ${e.message}` : e);
    return fallback();
  }
}

/** Purpose-limited view of a tool answer for the model: figures and labels only, no contact data. */
function summarise(a: CopilotAnswer) {
  return {
    denied: a.denied ?? false,
    title: a.title,
    summary: a.text,
    blocks: a.blocks.map((b) => (b.type === "table" ? { ...b, rows: b.rows.slice(0, 12) } : b)),
    dataNotes: a.dataNotes,
    pendingActions: a.actions.map((x) => x.summary),
  };
}
