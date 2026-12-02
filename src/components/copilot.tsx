"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { ArrowUp, ExternalLink, Info, LoaderCircle, Send, Sparkles, ThumbsDown, ThumbsUp, TriangleExclamationPoint } from "lucide-react";
import { cn } from "@/lib/utils";
import { askCopilotAction, confirmCopilotRemindersAction, copilotFeedbackAction } from "@/server/actions/shell";
import type { CopilotAnswer, CopilotAction } from "@/server/services/copilot";
import { buttonClass } from "./ui";
import { Modal, useAction, useToast } from "./client";

type Turn = { role: "user"; text: string } | { role: "assistant"; answer: CopilotAnswer; question: string };

const STARTERS = [
  "How are we doing this term?",
  "What's our collection rate by class?",
  "Who owes the most in Primary 3?",
  "Forecast cash flow for the next 90 days",
  "Any duplicate payments or unusual expenses?",
  "Draft reminders for parents more than 30 days late",
];

export function AnswerView({ answer, question, compact }: { answer: CopilotAnswer; question: string; compact?: boolean }) {
  const [rated, setRated] = useState<"up" | "down" | null>(null);
  const [rate] = useAction(copilotFeedbackAction, { refresh: false });
  return (
    <div className="space-y-3">
      <div>
        <div className="flex items-center gap-2 text-[12px] font-medium text-muted">
          <Sparkles className="size-3.5 text-cobalt-600" />{answer.title}
          {answer.engine === "claude" && <span className="rounded-full bg-line-2 px-1.5 text-[10px]">AI-phrased</span>}
        </div>
        <p className={cn("mt-1.5 text-[14px] leading-relaxed", answer.denied ? "text-owing-ink" : "text-ink")}>{answer.text}</p>
      </div>
      {answer.blocks.map((b, i) => {
        if (b.type === "metrics") return (
          <div key={i} className={cn("grid gap-2", compact ? "grid-cols-2" : "grid-cols-2 md:grid-cols-4")}>
            {b.items.map((m) => (
              <div key={m.label} className="rounded-2xl bg-line-2/70 px-3 py-2.5">
                <div className="text-[11.5px] text-muted">{m.label}</div>
                <div className="mt-0.5 font-display text-[18px] font-semibold num">{m.value}</div>
                {m.hint && <div className="text-[11px] text-subtle">{m.hint}</div>}
              </div>
            ))}
          </div>
        );
        if (b.type === "bullets") return <ul key={i} className="list-disc space-y-1 pl-5 text-[13px] text-ink-2">{b.items.map((x, j) => <li key={j}>{x}</li>)}</ul>;
        if (b.type === "bars") return (
          <ul key={i} className="space-y-1.5">
            {b.items.map((x) => (
              <li key={x.label} className="grid grid-cols-[110px_1fr_44px] items-center gap-2 text-[12.5px]">
                <span className="truncate text-muted">{x.label}</span>
                <span className="h-2 rounded-full bg-[#eef0f3]"><span className="block h-2 rounded-full" style={{ width: `${Math.max(2, x.value)}%`, background: x.value < 70 ? "#f47230" : "#2563eb" }} /></span>
                <span className="text-right font-medium num">{x.display}</span>
              </li>
            ))}
          </ul>
        );
        return (
          <div key={i} className="overflow-x-auto rounded-2xl ring-1 ring-line scrollbar-thin">
            <table className="w-full text-[12.5px]">
              <thead><tr>{b.columns.map((c, j) => <th key={c} className={cn("bg-line-2/60 px-3 py-2 font-medium text-muted", b.align?.[j] === "right" ? "text-right" : "text-left")}>{c}</th>)}</tr></thead>
              <tbody>{b.rows.map((r, ri) => <tr key={ri} className="border-t border-line-2">{r.map((c, j) => <td key={j} className={cn("px-3 py-2", b.align?.[j] === "right" && "text-right num")}>{c}</td>)}</tr>)}</tbody>
            </table>
          </div>
        );
      })}
      {answer.actions.map((a) => <ActionCard key={a.kind} action={a} />)}
      {answer.dataNotes.length > 0 && (
        <div className="flex gap-2 rounded-2xl bg-pending-soft px-3 py-2 text-[12px] text-pending-ink"><TriangleExclamationPoint className="mt-0.5 size-3.5 shrink-0" /><div>{answer.dataNotes.map((n, i) => <div key={i}>{n}</div>)}</div></div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {answer.citations.map((c) => (
          <Link key={c.href + c.label} href={c.href} className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[11.5px] font-medium text-cobalt-700 ring-1 ring-line hover:bg-cobalt-50">
            <ExternalLink className="size-3" />{c.label}
          </Link>
        ))}
        {answer.intent !== "help" && (
          <span className="ml-auto flex items-center gap-1">
            {rated ? <span className="text-[11.5px] text-muted">Thanks for the feedback</span> : (<>
              <button className="grid size-7 place-items-center rounded-full text-muted hover:bg-line-2" aria-label="Helpful" onClick={() => { setRated("up"); rate(question, answer.intent, "up"); }}><ThumbsUp className="size-3.5" /></button>
              <button className="grid size-7 place-items-center rounded-full text-muted hover:bg-line-2" aria-label="Not helpful or incorrect" onClick={() => { setRated("down"); rate(question, answer.intent, "down"); }}><ThumbsDown className="size-3.5" /></button>
            </>)}
          </span>
        )}
      </div>
    </div>
  );
}

function ActionCard({ action }: { action: CopilotAction }) {
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(false);
  const [send, pending] = useAction(confirmCopilotRemindersAction, { onSuccess: () => { setOpen(false); setDone(true); } });
  return (
    <div className="rounded-2xl bg-ink p-4 text-white">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-[13px] font-semibold">{action.label}</div>
          <div className="mt-0.5 text-[12px] text-white/65">{action.summary}. Requires your confirmation.</div>
        </div>
        <button disabled={done} onClick={() => setOpen(true)} className={buttonClass("lime", "sm")}>{done ? "Sent" : "Review & send"}</button>
      </div>
      <Modal open={open} onClose={() => setOpen(false)} title="Confirm before sending" width={560}
        footer={<><button className={buttonClass("ghost")} onClick={() => setOpen(false)}>Cancel</button>
          <button className={buttonClass("primary")} disabled={pending} onClick={() => send(action.payload)}>{pending ? <LoaderCircle className="size-4 animate-spin" /> : <Send className="size-4" />}{action.label}</button></>}>
        <p className="text-muted">Balances are re-checked at the moment of sending. Quiet hours and opt-outs are respected; every message is written to the delivery log.</p>
        <div className="mt-4 space-y-2">
          {action.preview.map((p) => (
            <div key={p.recipient} className="rounded-2xl bg-line-2/70 p-3 text-[13px]">
              <div className="mb-1 flex justify-between text-[12px] text-muted"><span>{p.recipient} · {p.channel}</span><span className="num">{p.amount}</span></div>
              {p.content}
            </div>
          ))}
        </div>
      </Modal>
    </div>
  );
}

export function CopilotChat({ initialQuestion, compact = false }: { initialQuestion?: string; compact?: boolean }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [q, setQ] = useState("");
  const [pending, start] = useTransition();
  const toast = useToast();
  const endRef = useRef<HTMLDivElement>(null);
  const asked = useRef(false);
  const ask = (question: string) => {
    if (!question.trim()) return;
    setQ("");
    const history = turns.map((t) => (t.role === "user" ? { role: "user" as const, content: t.text } : { role: "assistant" as const, content: t.answer.text }));
    setTurns((t) => [...t, { role: "user", text: question }]);
    start(async () => {
      const r = await askCopilotAction(question, history);
      if (r.ok) setTurns((t) => [...t, { role: "assistant", answer: r.data, question }]);
      else toast({ tone: "error", text: r.error });
    });
  };
  useEffect(() => { if (initialQuestion && !asked.current) { asked.current = true; ask(initialQuestion); } }, [initialQuestion]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [turns, pending]);
  return (
    <div className="flex h-full flex-col">
      <div className="flex-1 space-y-5 overflow-y-auto pb-4 scrollbar-thin">
        {turns.length === 0 && (
          <div className="py-4">
            <div className="flex items-start gap-3 rounded-2xl bg-cobalt-50 p-4 text-[13px] text-cobalt-800">
              <Info className="mt-0.5 size-4 shrink-0" />
              <p>Copilot answers only from records you're allowed to see. Every figure is calculated by Klas — not guessed — and links back to the source. It never sends messages or changes records without your confirmation.</p>
            </div>
            <div className={cn("mt-4 grid gap-2", compact ? "grid-cols-1" : "sm:grid-cols-2")}>
              {STARTERS.map((s) => <button key={s} onClick={() => ask(s)} className="rounded-2xl bg-white px-4 py-3 text-left text-[13.5px] ring-1 ring-line transition hover:ring-cobalt-300 hover:shadow-card">{s}</button>)}
            </div>
          </div>
        )}
        {turns.map((t, i) => t.role === "user" ? (
          <div key={i} className="flex justify-end"><div className="max-w-[80%] rounded-3xl rounded-br-lg bg-cobalt-600 px-4 py-2.5 text-[14px] text-white">{t.text}</div></div>
        ) : (
          <div key={i} className="flex gap-3">
            <span className="mt-1 grid size-8 shrink-0 place-items-center rounded-full bg-ink"><Sparkles className="size-4 text-lime-accent" /></span>
            <div className="min-w-0 flex-1 rounded-3xl rounded-tl-lg bg-white p-4 ring-1 ring-line"><AnswerView answer={t.answer} question={t.question} compact={compact} /></div>
          </div>
        ))}
        {pending && <div className="flex items-center gap-2 pl-11 text-[13px] text-muted"><LoaderCircle className="size-4 animate-spin" />Checking your records…</div>}
        <div ref={endRef} />
      </div>
      <form onSubmit={(e) => { e.preventDefault(); ask(q); }} className="flex items-center gap-2 rounded-full bg-ink p-1.5 pl-2 shadow-float">
        <span className="grid size-9 place-items-center rounded-full bg-lime-accent"><Sparkles className="size-4 text-ink" /></span>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask anything about fees, payments, payroll or spending…" aria-label="Ask Copilot" className="h-10 flex-1 bg-transparent px-2 text-[14px] text-white outline-none placeholder:text-white/45" />
        <button disabled={pending || !q.trim()} className="grid size-10 place-items-center rounded-full bg-white text-ink transition disabled:opacity-40" aria-label="Send"><ArrowUp className="size-4" /></button>
      </form>
    </div>
  );
}

/** Floating Copilot dock (dashboard). Opens a compact chat panel. */
export function CopilotDock({ suggestions }: { suggestions: string[] }) {
  const [open, setOpen] = useState(false);
  const [initial, setInitial] = useState<string | undefined>();
  return (
    <>
      {!open && (
        <div className="fixed bottom-5 left-1/2 z-40 w-[min(640px,calc(100vw-2rem))] -translate-x-1/2 lg:ml-[136px] no-print">
          <div className="rounded-[26px] bg-white/70 p-2 shadow-float ring-1 ring-white glass">
            <div className="mb-2 flex flex-wrap gap-1.5 px-1">
              {suggestions.slice(0, 3).map((s) => <button key={s} onClick={() => { setInitial(s); setOpen(true); }} className="rounded-full bg-white px-3 py-1 text-[12px] text-ink-2 ring-1 ring-line hover:ring-cobalt-300">{s} <span className="text-subtle">→</span></button>)}
            </div>
            <button onClick={() => { setInitial(undefined); setOpen(true); }} className="flex w-full items-center gap-3 rounded-full bg-ink p-1.5 text-left">
              <span className="grid size-9 place-items-center rounded-full bg-lime-accent"><Sparkles className="size-4 text-ink" /></span>
              <span className="flex-1 text-[13.5px] text-white/55">Ask Klas Copilot anything or search…</span>
              <span className="mr-2 text-[11px] text-white/40">AI assistant</span>
            </button>
          </div>
        </div>
      )}
      {open && (
        <div className="fixed bottom-4 right-4 z-[70] flex h-[min(680px,calc(100vh-2rem))] w-[min(480px,calc(100vw-2rem))] flex-col rounded-[30px] bg-canvas p-4 shadow-float ring-1 ring-line animate-fade-up no-print">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2 font-semibold"><span className="grid size-8 place-items-center rounded-full bg-ink"><Sparkles className="size-4 text-lime-accent" /></span>Klas Copilot</div>
            <div className="flex items-center gap-1">
              <Link href="/copilot" className="rounded-full px-3 py-1.5 text-[12.5px] font-medium text-cobalt-700 hover:bg-cobalt-50">Full screen</Link>
              <button onClick={() => setOpen(false)} className="rounded-full px-3 py-1.5 text-[12.5px] font-medium hover:bg-line-2">Close</button>
            </div>
          </div>
          <div className="min-h-0 flex-1"><CopilotChat compact initialQuestion={initial} /></div>
        </div>
      )}
    </>
  );
}
