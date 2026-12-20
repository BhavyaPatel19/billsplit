import { Bone, LoadingNote, RowsSkeleton, SlipSkeleton } from "@/components/ui/skeletons";

/** Opening a group: the header, tabs and slip outlines, laid out like the real page. */
export default function GroupLoading() {
  return (
    <div className="flex flex-col gap-8">
      <LoadingNote>Loading the group</LoadingNote>
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-4">
          <Bone className="h-4 w-24" />
          <div className="flex items-center gap-3 sm:gap-4">
            <Bone className="size-14 rounded-[14px]" />
            <div className="flex flex-col gap-2">
              <Bone className="h-7 w-48" />
              <Bone className="h-3.5 w-28" />
            </div>
          </div>
        </div>
        <div className="flex h-11 items-center gap-6 border-b border-line">
          {[16, 18, 14, 16, 14].map((w, i) => (
            <Bone key={i} className="h-3.5" style={{ width: `${w * 4}px` }} />
          ))}
        </div>
      </div>
      <SlipSkeleton className="md:max-w-xl" />
      <RowsSkeleton />
    </div>
  );
}
