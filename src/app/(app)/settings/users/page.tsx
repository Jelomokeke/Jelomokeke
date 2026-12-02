import { requireCtx } from "@/server/auth";
import { listMembers } from "@/server/services/admin";
import { listClasses } from "@/server/services/academic";
import { Card, CardHeader, PageHeader, SegTabs, StatusChip, Table, Td, Th, Tr, Chip } from "@/components/ui";
import { PERMISSION_GROUPS, PERMISSIONS, ROLE_LABELS, ROLE_PERMISSIONS, type Permission } from "@/lib/permissions";
import { ROLES } from "@/server/db/schema";
import { fmtDateTime } from "@/lib/dates";
import { SETTINGS_TABS } from "@/components/shell/settings-tabs";
import { InviteMember, MemberEditor } from "./client";
import { CircleCheck, Minus } from "lucide-react";
import { Fragment } from "react";

export const metadata = { title: "Users & roles" };

export default async function Users() {
  const ctx = await requireCtx("users.manage");
  const members = listMembers(ctx);
  const classes = listClasses(ctx.schoolId).map((c) => ({ id: c.id, name: c.name }));
  const perms = Object.keys(PERMISSIONS) as Permission[];
  return (
    <div className="mx-auto max-w-[1300px]">
      <PageHeader crumbs={[{ label: "Settings", href: "/settings" }, { label: "Users & roles" }]} title="Users & roles" subtitle="Role-based access, evaluated per permission on every request. Changes are audited." actions={<InviteMember />} />
      <div className="mb-5"><SegTabs active="Users & roles" tabs={SETTINGS_TABS} /></div>
      <Card>
        <Table>
          <thead><tr><Th>User</Th><Th>Roles</Th><Th>Scope</Th><Th>Last sign-in</Th><Th>Status</Th><Th /></tr></thead>
          <tbody>{members.map(({ m, u }) => (
            <Tr key={m.id}>
              <Td><div className="font-medium">{u.name}</div><div className="text-[12px] text-muted">{u.email}{m.title ? ` · ${m.title}` : ""}</div></Td>
              <Td><div className="flex flex-wrap gap-1">{m.roles.map((r) => <Chip key={r} icon={false} tone="info">{ROLE_LABELS[r]}</Chip>)}</div></Td>
              <Td className="text-[12.5px] text-muted">{m.roles.includes("teacher") && m.roles.length === 1 ? (m.assignedClassIds.length ? classes.filter((c) => m.assignedClassIds.includes(c.id)).map((c) => c.name).join(", ") : "No classes") : "Whole school"}</Td>
              <Td className="text-muted">{fmtDateTime(u.lastLoginAt)}</Td>
              <Td><StatusChip status={m.status === "active" ? "active" : "on_hold"} label={m.status} /></Td>
              <Td align="right"><MemberEditor membershipId={m.id} name={u.name} roles={m.roles} assigned={m.assignedClassIds} status={m.status === "suspended" ? "suspended" : "active"} classes={classes} self={u.id === ctx.userId} /></Td>
            </Tr>))}
          </tbody>
        </Table>
      </Card>
      <Card className="mt-4">
        <CardHeader title="Permission matrix" subtitle="What each role can do by default" />
        <div className="mt-3 overflow-x-auto scrollbar-thin">
          <table className="w-full text-[12px]">
            <thead><tr><th className="sticky left-0 bg-white px-4 py-2 text-left font-medium text-muted">Permission</th>{ROLES.map((r) => <th key={r} className="px-2 py-2 text-center font-medium text-muted">{ROLE_LABELS[r].split(" ")[0]}</th>)}</tr></thead>
            <tbody>
              {PERMISSION_GROUPS.map((g) => (
                <Fragment key={g.label}>
                  <tr><td colSpan={ROLES.length + 1} className="bg-line-2/60 px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">{g.label}</td></tr>
                  {perms.filter((p) => new RegExp(`^(${g.prefix})\\.`).test(p)).map((p) => (
                    <tr key={p} className="border-t border-line-2"><td className="sticky left-0 bg-white px-4 py-1.5">{PERMISSIONS[p]}</td>
                      {ROLES.map((r) => <td key={r} className="px-2 py-1.5 text-center">{ROLE_PERMISSIONS[r].includes(p) ? <CircleCheck className="mx-auto size-4 text-paid" aria-label="Allowed" /> : <Minus className="mx-auto size-3.5 text-line" aria-label="Not allowed" />}</td>)}</tr>
                  ))}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
