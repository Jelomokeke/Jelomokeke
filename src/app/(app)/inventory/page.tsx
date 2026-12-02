import { requireCtx } from "@/server/auth";
import { listInventory, stockMovements, uniformReplacementDue } from "@/server/services/operations";
import { Card, CardHeader, Chip, Money, PageHeader, SegTabs, Table, Td, Th, Tr, Stat } from "@/components/ui";
import { fmtDateTime, fmtDate } from "@/lib/dates";
import { nairaCompact } from "@/lib/money";
import { StockMove, ItemEditor } from "./client";

export const metadata = { title: "Inventory" };

export default async function Inventory({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const ctx = await requireCtx("inventory.view");
  const { tab = "Catalogue" } = await searchParams;
  const items = listInventory(ctx);
  const low = items.filter((i) => i.low);
  const moves = tab === "Movements" ? stockMovements(ctx) : [];
  const replace = tab === "Replacement reminders" ? uniformReplacementDue(ctx) : [];
  const canManage = ctx.permissions.has("inventory.manage");
  return (
    <div className="mx-auto max-w-[1300px]">
      <PageHeader crumbs={[{ label: "Operations" }, { label: "Inventory" }]} title="Uniforms, books & stock" subtitle="Billing an item to a student creates exactly one linked stock movement — editing an invoice never double-deducts."
        actions={canManage ? <ItemEditor /> : undefined} />
      <div className="mb-4 grid gap-4 sm:grid-cols-3">
        <Stat label="Catalogue items" value={String(items.length)} />
        <Stat label="Stock value (cost)" value={nairaCompact(items.reduce((a, i) => a + i.stockValueKobo, 0))} />
        <Stat label="At or below reorder level" value={String(low.length)} tone={low.length ? "lime" : "neutral"} sub={low.slice(0, 3).map((l) => `${l.name}${l.size ? ` ${l.size}` : ""}`).join(", ")} />
      </div>
      <div className="mb-4"><SegTabs active={tab} tabs={["Catalogue", "Movements", "Replacement reminders"].map((t) => ({ label: t, href: `/inventory?tab=${encodeURIComponent(t)}` }))} /></div>
      {tab === "Catalogue" && (
        <Card>
          <Table>
            <thead><tr><Th>Item</Th><Th>SKU</Th><Th>Category</Th><Th align="right">Price</Th><Th align="right">Cost</Th><Th align="right">In stock</Th><Th align="right">Reorder at</Th><Th /></tr></thead>
            <tbody>{items.map((i) => (
              <Tr key={i.id}>
                <Td className="font-medium">{i.name}{i.size && <span className="ml-1.5 text-muted">· {i.size}</span>}</Td><Td className="text-muted">{i.sku}</Td><Td className="capitalize">{i.category}</Td>
                <Td align="right"><Money kobo={i.priceKobo} /></Td><Td align="right"><Money kobo={i.costKobo} className="text-muted" /></Td>
                <Td align="right">{i.low ? <Chip tone="owing">{i.quantity}</Chip> : <span className="font-semibold num">{i.quantity}</span>}</Td><Td align="right" className="text-muted">{i.reorderLevel}</Td>
                <Td align="right">{canManage && <StockMove itemId={i.id} label={`${i.name}${i.size ? ` (${i.size})` : ""}`} />}</Td>
              </Tr>))}
            </tbody>
          </Table>
        </Card>
      )}
      {tab === "Movements" && (
        <Card><Table>
          <thead><tr><Th>When</Th><Th>Item</Th><Th>Type</Th><Th align="right">Qty</Th><Th>Student / note</Th><Th>By</Th></tr></thead>
          <tbody>{moves.map(({ m, item, st }) => <Tr key={m.id}><Td className="whitespace-nowrap text-muted">{fmtDateTime(m.createdAt)}</Td><Td>{item.name}{item.size ? ` (${item.size})` : ""}</Td><Td className="capitalize">{m.type}</Td><Td align="right" className={m.quantity < 0 ? "text-owing-ink" : "text-paid-ink"}>{m.quantity > 0 ? "+" : ""}{m.quantity}</Td><Td>{st ? `${st.firstName} ${st.lastName}` : m.note}</Td><Td className="text-muted">{m.actorName}</Td></Tr>)}</tbody>
        </Table></Card>
      )}
      {tab === "Replacement reminders" && (
        <Card><CardHeader title="Uniform replacement reminders" subtitle="Informational only — replacement isn't assumed to be compulsory" />
          <Table className="mt-3"><thead><tr><Th>Student</Th><Th>Item</Th><Th>Purchased</Th><Th>Suggested replacement</Th></tr></thead>
            <tbody>{replace.map((r, i) => <Tr key={i} href={`/students/${r.studentId}`}><Td className="font-medium">{r.student}</Td><Td>{r.item}</Td><Td>{fmtDate(r.purchased)}</Td><Td>{fmtDate(r.dueDate)}</Td></Tr>)}{!replace.length && <Tr><Td colSpan={4} className="py-8 text-center text-muted">No reminders due.</Td></Tr>}</tbody>
          </Table></Card>
      )}
    </div>
  );
}
