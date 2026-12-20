import { LoadingNote, RowsSkeleton, SlipSkeleton } from "@/components/ui/skeletons";

export default function DashboardLoading() {
  return (
    <div className="flex flex-col gap-10">
      <LoadingNote>Loading your groups</LoadingNote>
      <SlipSkeleton className="md:max-w-xl" />
      <RowsSkeleton rows={4} />
    </div>
  );
}
