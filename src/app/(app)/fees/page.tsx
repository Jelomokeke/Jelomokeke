import { requireCtx } from "@/server/auth";
import { getActiveTerm, listLevels, listTerms } from "@/server/services/academic";
import { getTemplates, listFeeCategories } from "@/server/services/billing";
import { Card, Chip, Money, PageHeader, Table, Td, Th, Tr } from "@/components/ui";
import { AutoSubmitSelect } from "@/components/client";
import { TemplateEditor, CopyTemplates } from "./client";

export const metadata = { title: "Fee setup" };

export default async function Fees({ searchParams }: { searchParams: Promise<{ term?: string }> }) {
  const ctx = await requireCtx("fees.view");
  const sp = await searchParams;
  const terms = listTerms(ctx.schoolId);
  const termId = sp.term ?? getActiveTerm(ctx.schoolId)?.id ?? terms[0]!.id;
  const term = terms.find((t) => t.id === termId)!;
  const levels = listLevels(ctx.schoolId);
  const tpls = getTemplates(ctx.schoolId, termId);
  const cats = listFeeCategories(ctx.schoolId);
  const editable = ctx.permissions.has("fees.manage") && !["closed", "archived"].includes(term.status);
  return (
    <div className="mx-auto max-w-[1300px]">
      <PageHeader crumbs={[{ label: "Fees & Payments" }, { label: "Fee setup" }]} title="Fee templates" subtitle="Reusable class fee templates per term. Editing a template creates a new version; invoices already published keep their snapshot."
        actions={<>
          <form><AutoSubmitSelect name="term" defaultValue={termId} label="Term">{terms.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</AutoSubmitSelect></form>
          {editable && <CopyTemplates toTermId={termId} terms={terms.filter((t) => t.id !== termId).map((t) => ({ id: t.id, label: t.label }))} />}
        </>} />
      <Card>
        <Table>
          <thead><tr><Th>Class level</Th><Th>Compulsory items</Th><Th>Optional</Th><Th align="right">Compulsory total</Th><Th>Version</Th><Th /></tr></thead>
          <tbody>
            {levels.map((l) => {
              const t = tpls.find((x) => x.levelId === l.id);
              const comp = t?.items.filter((i) => !i.isOptional) ?? [];
              return (
                <Tr key={l.id}>
                  <Td className="font-medium">{l.name}</Td>
                  <Td>{t ? <div className="flex max-w-[460px] flex-wrap gap-1">{comp.map((i) => <Chip key={i.id} icon={false}>{i.label}</Chip>)}</div> : <Chip tone="pending">No template</Chip>}</Td>
                  <Td>{t?.items.filter((i) => i.isOptional).map((i) => <div key={i.id} className="text-[12px] text-muted">{i.label}</div>)}</Td>
                  <Td align="right"><Money kobo={comp.reduce((a, i) => a + i.amountKobo, 0)} className="font-semibold" /></Td>
                  <Td>{t ? `v${t.version}` : "—"}</Td>
                  <Td align="right">{editable && <TemplateEditor termId={termId} levelId={l.id} levelName={l.name} categories={cats.map((c) => ({ id: c.id, name: c.name }))}
                    initial={t ? { name: t.name, items: t.items.map((i) => ({ categoryId: i.categoryId, label: i.label, amount: (i.amountKobo / 100).toFixed(2), isOptional: i.isOptional })) } : null} />}</Td>
                </Tr>
              );
            })}
          </tbody>
        </Table>
      </Card>
      <Card className="mt-4 p-5">
        <div className="mb-3 text-[14px] font-semibold">Fee categories</div>
        <div className="flex flex-wrap gap-2">{cats.map((c) => <Chip key={c.id} icon={false} tone={c.kind === "compulsory" ? "info" : "neutral"}>{c.name} · {c.kind}{c.discountable ? " · discountable" : ""}</Chip>)}</div>
        <p className="mt-3 text-[12px] text-muted">Allocation priority decides which items an oldest-first payment settles first. Discount schemes only apply to discountable categories.</p>
      </Card>
    </div>
  );
}
