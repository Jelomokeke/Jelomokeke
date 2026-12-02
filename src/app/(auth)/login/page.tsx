import { redirect } from "next/navigation";
import { getCtx } from "@/server/auth";
import { KlasLogo } from "@/components/shell/logo";
import { LoginForm } from "./form";
import { CircleCheck } from "lucide-react";

export const metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  if (await getCtx()) redirect("/");
  const { next } = await searchParams;
  return (
    <div className="canvas-wash grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <section className="relative hidden overflow-hidden p-3 lg:block">
        <div className="relative flex h-full flex-col justify-between overflow-hidden rounded-[32px] bg-ink p-10 text-white">
          <div className="pointer-events-none absolute -right-24 -top-24 size-[420px] rounded-full bg-cobalt-600/40 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-32 -left-16 size-[360px] rounded-full bg-lime-accent/20 blur-3xl" />
          <div className="relative flex items-center gap-2.5">
            <span className="rounded-xl bg-white p-1"><KlasLogo size={26} /></span>
          </div>
          <div className="relative">
            <p className="text-[13px] font-medium uppercase tracking-[0.18em] text-lime-accent">Built for Nigerian schools</p>
            <h1 className="mt-4 max-w-lg font-display text-[44px] font-semibold leading-[1.05] tracking-tight">School finance,<br />finally effortless.</h1>
            <p className="mt-5 max-w-md text-[15px] text-white/70">Bill every family accurately, record payments in seconds, see who owes what, and close each term with confidence — in Naira, on any device.</p>
            <ul className="mt-8 space-y-3 text-[14px] text-white/85">
              {["Term invoices with sibling discounts, services & arrears", "Receipts in one tap — print, PDF or WhatsApp", "Guided term rollover that never double-counts", "Klas Copilot answers from your verified records"].map((t) => (
                <li key={t} className="flex items-center gap-2.5"><CircleCheck className="size-4 text-lime-accent" />{t}</li>
              ))}
            </ul>
          </div>
          <div className="relative grid grid-cols-3 gap-3">
            {[["₦", "kobo-exact Naira maths"], ["7", "built-in staff roles"], ["0", "payments ever deleted"]].map(([v, l]) => (
              <div key={l} className="rounded-2xl bg-white/[0.07] p-4 ring-1 ring-white/10 backdrop-blur">
                <div className="font-display text-2xl font-semibold num">{v}</div>
                <div className="mt-1 text-[12px] text-white/60">{l}</div>
              </div>
            ))}
          </div>
        </div>
      </section>
      <section className="flex items-center justify-center p-6">
        <div className="w-full max-w-[400px]">
          <div className="lg:hidden"><KlasLogo /></div>
          <h2 className="mt-8 text-[28px] font-semibold lg:mt-0">Welcome back</h2>
          <p className="mt-1.5 text-[14px] text-muted">Sign in to your school's workspace.</p>
          <LoginForm next={next ?? "/"} />
          <p className="mt-6 text-[13px] text-muted">New school? <a href="/signup" className="font-medium text-cobalt-700">Create a workspace</a></p>
        </div>
      </section>
    </div>
  );
}
