"use client";

import { useState } from "react";
import { Pencil, UserPlus } from "lucide-react";
import { buttonClass, Callout, Field, Input, Select } from "@/components/ui";
import { Drawer, useAction, CopyButton } from "@/components/client";
import { inviteMemberAction, updateMemberAction } from "@/server/actions/settings";
import { ROLE_LABELS } from "@/lib/permissions";
import type { Role } from "@/server/db/schema";

const ROLES = Object.keys(ROLE_LABELS) as Role[];

function RolePicker({ value, onChange }: { value: Role[]; onChange: (r: Role[]) => void }) {
  return <div className="grid gap-2">{ROLES.map((r) => <label key={r} className="flex items-center gap-2 rounded-xl px-3 py-2 text-[13px] ring-1 ring-line"><input type="checkbox" checked={value.includes(r)} onChange={(e) => onChange(e.target.checked ? [...value, r] : value.filter((x) => x !== r))} />{ROLE_LABELS[r]}</label>)}</div>;
}

export function MemberEditor({ membershipId, name, roles, assigned, status, classes, self }: { membershipId: string; name: string; roles: Role[]; assigned: string[]; status: "active" | "suspended"; classes: { id: string; name: string }[]; self: boolean }) {
  const [open, setOpen] = useState(false);
  const [r, setR] = useState(roles);
  const [a, setA] = useState(assigned);
  const [s, setS] = useState(status);
  const [save, pending] = useAction(updateMemberAction, { onSuccess: () => setOpen(false) });
  return (
    <>
      <button onClick={() => setOpen(true)} className={buttonClass("ghost", "sm")}><Pencil className="size-3.5" />Edit</button>
      <Drawer open={open} onClose={() => setOpen(false)} title={name} subtitle="Access changes apply on the user's very next request" footer={<button className={buttonClass("primary")} disabled={pending || !r.length} onClick={() => save(membershipId, r, a, s)}>Save</button>}>
        <div className="space-y-5">
          <RolePicker value={r} onChange={setR} />
          {r.includes("teacher") && <Field label="Classes this teacher can see"><div className="flex flex-wrap gap-2">{classes.map((c) => <label key={c.id} className="flex items-center gap-1.5 rounded-full px-3 py-1 text-[12.5px] ring-1 ring-line"><input type="checkbox" checked={a.includes(c.id)} onChange={(e) => setA(e.target.checked ? [...a, c.id] : a.filter((x) => x !== c.id))} />{c.name}</label>)}</div></Field>}
          {!self && <Field label="Status"><Select value={s} onChange={(e) => setS(e.target.value as "active")}><option value="active">Active</option><option value="suspended">Suspended (can't sign in to this school)</option></Select></Field>}
        </div>
      </Drawer>
    </>
  );
}

export function InviteMember() {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ name: "", email: "", title: "", roles: ["bursar"] as Role[] });
  const [temp, setTemp] = useState<string | null>(null);
  const [save, pending] = useAction(inviteMemberAction, { onSuccess: setTemp });
  return (
    <>
      <button onClick={() => { setOpen(true); setTemp(null); }} className={buttonClass("primary")}><UserPlus className="size-4" />Invite user</button>
      <Drawer open={open} onClose={() => setOpen(false)} title="Invite a user" footer={!temp && <button className={buttonClass("primary")} disabled={pending || !f.name || !f.email || !f.roles.length} onClick={() => save(f)}>Create account</button>}>
        {temp ? (
          <Callout tone="success" title="Account created">Temporary password: <code className="rounded bg-white px-1.5 font-semibold">{temp}</code> <span className="ml-2 inline-block"><CopyButton text={temp} /></span><p className="mt-2">Share it privately. It's shown only once.</p></Callout>
        ) : (
          <div className="space-y-4">
            <Field label="Full name"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
            <Field label="Email"><Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
            <Field label="Job title"><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
            <RolePicker value={f.roles} onChange={(roles) => setF({ ...f, roles })} />
          </div>
        )}
      </Drawer>
    </>
  );
}
