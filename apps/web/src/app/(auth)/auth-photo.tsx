"use client";

import Image from "next/image";
import { usePathname } from "next/navigation";

const SCENES = {
  "/login": {
    src: "/photos/dinner-cheers.jpg",
    alt: "Friends raising glasses over a shared dinner",
    bill: "Friday dinner",
    line: "$186.40 split 5 ways. Settled the next morning.",
  },
  "/signup": {
    src: "/photos/road-trip-van.jpg",
    alt: "Three friends laughing in a van on a road trip",
    bill: "Road trip, day two",
    line: "Gas, snacks and a campsite. Nobody kept a spreadsheet.",
  },
  "/verify-email": {
    src: "/photos/camping.jpg",
    alt: "Friends sitting outside a bell tent in a forest",
    bill: "Campsite, 2 nights",
    line: "$96.00 split 6 ways, including the friend who joined late.",
  },
  default: {
    src: "/photos/coffee-overhead.jpg",
    alt: "Four coffee cups on a round table seen from above",
    bill: "Coffee run",
    line: "$18.60 split 4 ways. Small bills add up; BillSplit keeps count.",
  },
} as const;

/** The photo half of the sign-in screens: a real moment and the bill it turned into. */
export function AuthPhoto() {
  const path = usePathname();
  const scene = SCENES[path as keyof typeof SCENES] ?? SCENES.default;
  return (
    <div className="relative isolate h-56 overflow-hidden lg:h-auto lg:min-h-screen">
      <Image
        src={scene.src}
        alt={scene.alt}
        fill
        preload
        sizes="(min-width: 1024px) 50vw, 100vw"
        className="-z-10 object-cover"
      />
      <div
        aria-hidden
        className="absolute inset-0 -z-10 bg-gradient-to-t from-black/75 via-black/20 to-transparent"
      />
      <div className="absolute inset-x-0 bottom-0 hidden flex-col gap-2 p-10 text-white lg:flex">
        <p className="text-sm font-semibold text-white/80">{scene.bill}</p>
        <p className="max-w-md text-3xl font-semibold leading-tight tracking-tight">{scene.line}</p>
      </div>
    </div>
  );
}
