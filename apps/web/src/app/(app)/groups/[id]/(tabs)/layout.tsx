import { GroupDetailSchema } from "@billsplit/contracts";
import { notFound } from "next/navigation";
import { ViewTransition, type ReactNode } from "react";
import { serverApi } from "@/lib/server-api";
import { GroupHeader } from "./group-header";
import { GroupTabs } from "./group-tabs";

/** Shared by the group's tab pages: the header and tabs stay put while the page below changes. */
export default async function GroupTabsLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const group = await serverApi(`/groups/${id}`, GroupDetailSchema);
  if (!group) notFound();

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-3">
        <GroupHeader group={group} />
        <GroupTabs groupId={group.id} />
      </div>
      {/* Tab pages cross-fade into each other; the header and tabs above stay put. */}
      <ViewTransition>{children}</ViewTransition>
    </div>
  );
}
