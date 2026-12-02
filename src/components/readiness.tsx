import Link from "next/link";
import { CircleCheck, Circle } from "lucide-react";
import type { ReadinessItem } from "@/server/services/onboarding";
import { ActionButton } from "./client";
import { activateTermAction } from "@/server/actions/onboarding";

export function Readiness({ items, termId, termLabel, canActivate }: { items: ReadinessItem[]; termId: string; termLabel: string; canActivate: boolean }) {
  const done = items.filter((i) => i.done).length;
  const prereq = items.filter((i) => i.key !== "activate" && i.key !== "users").every((i) => i.done);
  return (
    <div className="mb-6 overflow-hidden rounded-[28px] bg-ink p-6 text-white">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div><div className="text-[12px] font-semibold uppercase tracking-[0.16em] text-lime-accent">Getting started · {done}/{items.length}</div><h2 className="mt-2 text-[22px] font-semibold">Readiness checklist</h2><p className="text-[13px] text-white/60">Complete these before activating {termLabel}.</p></div>
        {canActivate && <ActionButton variant="lime" disabled={!prereq} action={activateTermAction} args={[termId]}>Activate {termLabel}</ActionButton>}
      </div>
      <ul className="mt-5 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((i) => (
          <li key={i.key}><Link href={i.href} className="flex items-start gap-3 rounded-2xl bg-white/[0.06] p-3 ring-1 ring-white/10 hover:bg-white/10">
            {i.done ? <CircleCheck className="mt-0.5 size-4 text-lime-accent" /> : <Circle className="mt-0.5 size-4 text-white/40" />}
            <span><span className="block text-[13.5px] font-medium">{i.label}</span><span className="text-[12px] text-white/55">{i.hint}</span></span>
          </Link></li>
        ))}
      </ul>
    </div>
  );
}
