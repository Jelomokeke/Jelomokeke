import { requireCtx } from "@/server/auth";
import { listClasses } from "@/server/services/academic";
import { listHouseholds } from "@/server/services/students";
import { PageHeader } from "@/components/ui";
import { AdmitForm } from "./form";

export const metadata = { title: "Admit student" };

export default async function NewStudent({ searchParams }: { searchParams: Promise<{ household?: string }> }) {
  const ctx = await requireCtx("students.manage");
  const { household } = await searchParams;
  const classes = listClasses(ctx.schoolId).map((c) => ({ id: c.id, name: c.name }));
  const households = listHouseholds(ctx).map((h) => ({ id: h.id, label: `${h.name} (${h.code})`, kids: h.students.map((s) => s.firstName).join(", ") }));
  return (
    <div className="mx-auto max-w-[1100px]">
      <PageHeader crumbs={[{ label: "Students", href: "/students" }, { label: "Admit student" }]} title="Admit a student" subtitle="Klas checks for possible duplicates as you type — it shows matches instead of silently merging." />
      <AdmitForm classes={classes} households={households} defaultHousehold={household} />
    </div>
  );
}
