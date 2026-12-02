import Link from "next/link";
import { KlasLogo } from "@/components/shell/logo";
import { SignupForm } from "./form";

export const metadata = { title: "Create your school" };

export default function Signup() {
  return (
    <div className="canvas-wash grid min-h-screen place-items-center p-6">
      <div className="w-full max-w-[520px]">
        <KlasLogo />
        <div className="card mt-6 p-8">
          <h1 className="text-[26px] font-semibold">Set up your school</h1>
          <p className="mt-1 text-[14px] text-muted">We'll create your workspace with Creche–Primary 6 classes, a three-term calendar and Naira defaults. You can change everything during setup.</p>
          <SignupForm />
        </div>
        <p className="mt-4 text-center text-[13px] text-muted">Already using Klas? <Link href="/login" className="font-medium text-cobalt-700">Sign in</Link></p>
      </div>
    </div>
  );
}
