import { Sparkles } from "lucide-react";
import { notFound } from "next/navigation";
import { AssistantStateSchema, GroupDetailSchema } from "@billsplit/contracts";
import { serverApi } from "@/lib/server-api";
import { AskBox } from "./ask-box";

export const metadata = { title: "Ask AI · BillSplit" };

export default async function AskPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [group, assistant] = await Promise.all([
    serverApi(`/groups/${id}`, GroupDetailSchema),
    serverApi(`/groups/${id}/assistant`, AssistantStateSchema),
  ]);
  if (!group) notFound();

  return assistant?.available ? (
    <AskBox groupId={id} initial={assistant} />
  ) : (
    <div className="flex flex-col items-center gap-2 rounded-panel border border-dashed border-line bg-surface px-6 py-14 text-center">
      <Sparkles className="size-8 text-slate" aria-hidden />
      <h2 className="text-lg font-semibold">The assistant is off right now</h2>
      <p className="max-w-sm text-sm text-slate">
        Questions about {group.name} will work again once it&rsquo;s back.
      </p>
    </div>
  );
}
