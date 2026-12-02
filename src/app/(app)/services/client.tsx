"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { buttonClass, Field, Input, Select } from "@/components/ui";
import { Drawer, useAction } from "@/components/client";
import { saveServiceAction } from "@/server/actions/ops";

export function ServiceEditor() {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ type: "club" as "bus" | "club" | "meal" | "aftercare" | "other", name: "", price: "", capacity: "", schedule: "", coordinator: "", stops: "" });
  const [save, pending] = useAction(saveServiceAction, { onSuccess: () => setOpen(false) });
  return (
    <>
      <button className={buttonClass("primary")} onClick={() => setOpen(true)}><Plus className="size-4" />New service</button>
      <Drawer open={open} onClose={() => setOpen(false)} title="New service" footer={<><button className={buttonClass("ghost")} onClick={() => setOpen(false)}>Cancel</button><button className={buttonClass("primary")} disabled={pending || !f.name || !f.price} onClick={() => save({ ...f, capacity: f.capacity ? Number(f.capacity) : null })}>Save</button></>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Type"><Select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as typeof f.type })}><option value="bus">Bus route</option><option value="club">Club</option><option value="meal">Meal plan</option><option value="aftercare">After-care</option><option value="other">Other</option></Select></Field>
          <Field label="Name"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="Price per term (₦)"><Input value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} /></Field>
          <Field label="Capacity"><Input type="number" value={f.capacity} onChange={(e) => setF({ ...f, capacity: e.target.value })} /></Field>
          <Field label="Schedule" className="sm:col-span-2"><Input value={f.schedule} onChange={(e) => setF({ ...f, schedule: e.target.value })} placeholder="e.g. Tuesdays, 2:30pm" /></Field>
          <Field label="Coordinator / driver" className="sm:col-span-2"><Input value={f.coordinator} onChange={(e) => setF({ ...f, coordinator: e.target.value })} /></Field>
          {f.type === "bus" && <Field label="Pickup points" hint="Comma-separated" className="sm:col-span-2"><Input value={f.stops} onChange={(e) => setF({ ...f, stops: e.target.value })} /></Field>}
        </div>
      </Drawer>
    </>
  );
}
