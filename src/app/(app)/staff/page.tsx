import Link from "next/link";
import { requireCtx } from "@/server/auth";
import { listStaff } from "@/server/services/payroll";
import { Avatar, Card, Money, PageHeader, StatusChip, Table, Td, Th, Tr, Stat } from "@/components/ui";
import { displayPhone, hashColor } from "@/lib/utils";
import { fmtDate } from "@/lib/dates";
import { nairaCompact } from "@/lib/money";
import { StaffEditor } from "./client";

export const metadata = { title: "Staff" };

export default async function Staff() {
  const ctx = await requireCtx("staff.view");
  const staff = listStaff(ctx);
  const depts = [...new Set(staff.map((s) => s.department))];
  const showPay = ctx.permissions.has("payroll.view");
  return (
    <div className="mx-auto max-w-[1300px]">
      <PageHeader crumbs={[{ label: "Operations" }, { label: "Staff" }]} title="Staff directory" subtitle="Salary and bank details are visible only to authorised payroll roles."
        actions={ctx.permissions.has("staff.manage") ? <StaffEditor /> : undefined} />
      <div className="mb-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Active staff" value={String(staff.filter((s) => s.status === "active").length)} sub={`${depts.length} departments`} tone="cobalt" />
        {depts.slice(0, 3).map((d) => <Stat key={d} label={d} value={String(staff.filter((s) => s.department === d).length)} sub={showPay ? `${nairaCompact(staff.filter((s) => s.department === d).reduce((a, s) => a + (s.basicSalaryKobo ?? 0), 0))} basic / month` : "people"} />)}
      </div>
      <Card>
        <Table>
          <thead><tr><Th>Name</Th><Th>Role</Th><Th>Department</Th><Th className="hidden md:table-cell">Contact</Th><Th className="hidden lg:table-cell">Started</Th>{showPay && <Th align="right">Basic / month</Th>}<Th className="hidden md:table-cell">Bank</Th><Th>Status</Th></tr></thead>
          <tbody>
            {staff.map((s) => (
              <Tr key={s.id} href={`/staff/${s.id}`}>
                <Td><div className="flex items-center gap-3"><Avatar name={`${s.firstName} ${s.lastName}`} size={32} color={hashColor(s.id)} /><div><Link href={`/staff/${s.id}`} className="font-medium">{s.firstName} {s.lastName}</Link><div className="text-[11.5px] text-muted">{s.employeeId}</div></div></div></Td>
                <Td>{s.jobTitle}</Td><Td>{s.department}</Td>
                <Td className="hidden md:table-cell text-muted">{displayPhone(s.phone)}</Td>
                <Td className="hidden lg:table-cell">{fmtDate(s.startDate)}</Td>
                {showPay && <Td align="right">{s.basicSalaryKobo !== null ? <Money kobo={s.basicSalaryKobo} /> : "—"}</Td>}
                <Td className="hidden md:table-cell text-[12.5px] text-muted">{s.bankName} · {s.accountNumber}</Td>
                <Td><StatusChip status={s.status === "on_leave" ? "on_hold" : s.status === "exited" ? "withdrawn" : "active"} /></Td>
              </Tr>
            ))}
          </tbody>
        </Table>
      </Card>
    </div>
  );
}
