"use client";

import { Mail, MessageCircle, Printer } from "lucide-react";
import { buttonClass } from "@/components/ui";
import { receiptEventAction } from "@/server/actions/finance";

export function ReceiptActions({ paymentId, whatsapp, email }: { paymentId: string; whatsapp: string | null; email: string | null }) {
  return (
    <>
      {whatsapp && <a href={whatsapp} target="_blank" rel="noreferrer" onClick={() => receiptEventAction(paymentId, "shared_whatsapp")} className={buttonClass("secondary")}><MessageCircle className="size-4" />WhatsApp</a>}
      {email && <a href={email} onClick={() => receiptEventAction(paymentId, "emailed")} className={buttonClass("secondary")}><Mail className="size-4" />Email</a>}
      <button onClick={() => { receiptEventAction(paymentId, "printed"); window.print(); }} className={buttonClass("primary")}><Printer className="size-4" />Print / PDF</button>
    </>
  );
}
