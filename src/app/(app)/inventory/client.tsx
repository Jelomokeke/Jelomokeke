"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { buttonClass, Field, Input, Select } from "@/components/ui";
import { Drawer, useAction } from "@/components/client";
import { moveStockAction, saveItemAction } from "@/server/actions/ops";

export function StockMove({ itemId, label }: { itemId: string; label: string }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ type: "receive" as "receive" | "issue" | "return" | "damage" | "adjust", quantity: "1", unitCost: "", note: "" });
  const [go, pending] = useAction(moveStockAction, { onSuccess: () => setOpen(false) });
  return (
    <>
      <button className={buttonClass("secondary", "sm")} onClick={() => setOpen(true)}>Move stock</button>
      <Drawer open={open} onClose={() => setOpen(false)} title={label} subtitle="To sell an item to a student, add it to a one-off invoice from their profile — stock is deducted automatically." footer={<button className={buttonClass("primary")} disabled={pending} onClick={() => go({ itemId, type: f.type, quantity: Number(f.quantity), unitCost: f.unitCost || undefined, note: f.note || undefined })}>Save</button>}>
        <div className="grid gap-4">
          <Field label="Movement"><Select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as typeof f.type })}><option value="receive">Received from supplier</option><option value="issue">Issued (no charge)</option><option value="return">Returned</option><option value="damage">Damaged / written off</option><option value="adjust">Stock-count adjustment (±)</option></Select></Field>
          <Field label="Quantity" hint={f.type === "adjust" ? "Use a negative number to reduce" : undefined}><Input type="number" value={f.quantity} onChange={(e) => setF({ ...f, quantity: e.target.value })} /></Field>
          {f.type === "receive" && <Field label="Unit cost (₦)"><Input value={f.unitCost} onChange={(e) => setF({ ...f, unitCost: e.target.value })} /></Field>}
          <Field label="Note"><Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
        </div>
      </Drawer>
    </>
  );
}

export function ItemEditor() {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ name: "", category: "uniform" as "uniform" | "book" | "stationery" | "other", size: "", sku: "", price: "", cost: "", reorderLevel: "5" });
  const [go, pending] = useAction(saveItemAction, { onSuccess: () => setOpen(false) });
  return (
    <>
      <button className={buttonClass("primary")} onClick={() => setOpen(true)}><Plus className="size-4" />New item</button>
      <Drawer open={open} onClose={() => setOpen(false)} title="New catalogue item" footer={<button className={buttonClass("primary")} disabled={pending || !f.name || !f.sku} onClick={() => go({ ...f, reorderLevel: Number(f.reorderLevel) })}>Save</button>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" className="sm:col-span-2"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="Category"><Select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value as typeof f.category })}><option value="uniform">Uniform</option><option value="book">Book</option><option value="stationery">Stationery</option><option value="other">Other</option></Select></Field>
          <Field label="Size / variant"><Input value={f.size} onChange={(e) => setF({ ...f, size: e.target.value })} /></Field>
          <Field label="SKU"><Input value={f.sku} onChange={(e) => setF({ ...f, sku: e.target.value })} /></Field>
          <Field label="Reorder level"><Input type="number" value={f.reorderLevel} onChange={(e) => setF({ ...f, reorderLevel: e.target.value })} /></Field>
          <Field label="Selling price (₦)"><Input value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} /></Field>
          <Field label="Cost price (₦)"><Input value={f.cost} onChange={(e) => setF({ ...f, cost: e.target.value })} /></Field>
        </div>
      </Drawer>
    </>
  );
}
