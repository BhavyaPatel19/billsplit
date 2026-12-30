import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  GroupDetailSchema,
  ReceiptClaimsResponseSchema,
  ReceiptSchema,
} from "@billsplit/contracts";
import { serverApi } from "@/lib/server-api";
import { ExpenseForm } from "./expense-form";

export const metadata = { title: "Add expense · BillSplit" };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function NewExpensePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ receiptId?: string }>;
}) {
  const { id } = await params;
  const { receiptId } = await searchParams;
  const fromReceipt = receiptId && UUID_RE.test(receiptId) ? receiptId : null;
  const [group, initialReceipt, claims] = await Promise.all([
    serverApi(`/groups/${id}`, GroupDetailSchema),
    fromReceipt
      ? serverApi(`/groups/${id}/receipts/${fromReceipt}`, ReceiptSchema)
      : Promise.resolve(null),
    fromReceipt
      ? serverApi(`/groups/${id}/receipts/${fromReceipt}/claims`, ReceiptClaimsResponseSchema)
      : Promise.resolve(null),
  ]);
  if (!group) notFound();
  return (
    <div className="flex flex-col gap-6">
      <Link
        href={`/groups/${group.id}`}
        className="inline-flex items-center gap-1 text-sm text-slate hover:underline dark:text-slate pointer-coarse:min-h-11"
      >
        <ArrowLeft className="size-4" aria-hidden /> {group.name}
      </Link>
      <h1 className="text-4xl font-semibold tracking-[-0.03em]">
        {initialReceipt?.ocr ? "Split scanned receipt" : "Add an expense"}
      </h1>
      <ExpenseForm
        group={group}
        initialReceipt={initialReceipt}
        initialClaims={claims?.claims ?? []}
      />
    </div>
  );
}
