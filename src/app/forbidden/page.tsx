import Link from "next/link";
import { Lock } from "lucide-react";
import { PERMISSIONS, type Permission } from "@/lib/permissions";
import { buttonClass } from "@/components/ui";

export default async function Forbidden({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  const { p } = await searchParams;
  const what = p && p in PERMISSIONS ? PERMISSIONS[p as Permission] : null;
  return (
    <div className="canvas-wash grid min-h-screen place-items-center p-6">
      <div className="card max-w-md p-8 text-center">
        <div className="mx-auto grid size-12 place-items-center rounded-2xl bg-line-2"><Lock className="size-5" /></div>
        <h1 className="mt-4 text-xl font-semibold">This area isn't available for your role</h1>
        <p className="mt-2 text-[14px] text-muted">{what ? <>It requires the permission to <b className="text-ink">{what.toLowerCase()}</b>.</> : "You don't have access to this page."} Ask your proprietor or administrator if you need it.</p>
        <Link href="/" className={buttonClass("dark", "md", "mt-6")}>Back to Klas</Link>
      </div>
    </div>
  );
}
