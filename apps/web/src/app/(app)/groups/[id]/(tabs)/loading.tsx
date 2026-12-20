import { Bone, LoadingNote, RowsSkeleton } from "@/components/ui/skeletons";

/** Switching tabs: the header and tabs stay, only the page below waits. */
export default function TabLoading() {
  return (
    <div className="flex flex-col gap-6">
      <LoadingNote>Loading</LoadingNote>
      <Bone className="h-8 w-44" />
      <Bone className="h-4 w-80 max-w-full" />
      <RowsSkeleton rows={4} />
    </div>
  );
}
