import { requireCtx } from "@/server/auth";
import { llmEnabled } from "@/server/services/copilot-llm";
import { CopilotChat } from "@/components/copilot";
import { PageHeader, Chip } from "@/components/ui";

export const metadata = { title: "Klas Copilot" };

export default async function CopilotPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await requireCtx("copilot.use");
  const { q } = await searchParams;
  return (
    <div className="mx-auto flex h-[calc(100vh-7.5rem)] max-w-[920px] flex-col">
      <PageHeader crumbs={[{ label: "Workspace" }, { label: "Klas Copilot" }]} title="Klas Copilot"
        subtitle={<>Ask about collections, debtors, payroll, spending and forecasts. <Chip icon={false} tone={llmEnabled() ? "lime" : "neutral"} className="ml-1">{llmEnabled() ? "Natural-language mode (Claude)" : "Built-in intent engine"}</Chip></>} />
      <div className="min-h-0 flex-1"><CopilotChat initialQuestion={q} /></div>
    </div>
  );
}
