import Image from "next/image";
import Link from "next/link";
import type { CSSProperties } from "react";
import { Button } from "@/components/ui/button";
import { fetchApiHealth } from "@/lib/api";
import { getServerSession } from "@/lib/session";
import { cn } from "@/lib/utils";
import { LogoMark } from "@/components/ui/logo-mark";

export const dynamic = "force-dynamic";

interface Moment {
  src: string;
  alt: string;
  /** Rendered width at the reel's 18rem height, from the photo's aspect ratio. */
  ratio: number;
  bill: string;
  amount: string;
  split: string;
}

// Every photo is a moment that ends in a shared bill, tagged the way BillSplit would record it.
const TOP: Moment[] = [
  {
    src: "/photos/dinner-cheers.jpg",
    alt: "Friends raising glasses over a shared dinner",
    ratio: 1.5,
    bill: "Friday dinner",
    amount: "$186.40",
    split: "split 5 ways",
  },
  {
    src: "/photos/road-trip-van.jpg",
    alt: "Three friends laughing in a van on a road trip",
    ratio: 1.5,
    bill: "Gas, day two",
    amount: "$72.18",
    split: "split 3 ways",
  },
  {
    src: "/photos/pizza-overhead.jpg",
    alt: "Hands reaching for slices from two pizza boxes",
    ratio: 0.67,
    bill: "Pizza night",
    amount: "$54.00",
    split: "split 4 ways",
  },
  {
    src: "/photos/groceries-bag.jpg",
    alt: "A mesh bag full of vegetables and drinks",
    ratio: 1.5,
    bill: "Weekly groceries",
    amount: "$63.27",
    split: "by item",
  },
  {
    src: "/photos/camping.jpg",
    alt: "Friends sitting outside a bell tent in a forest",
    ratio: 1.5,
    bill: "Campsite, 2 nights",
    amount: "$96.00",
    split: "split 6 ways",
  },
  {
    src: "/photos/coffee-overhead.jpg",
    alt: "Four coffee cups on a round table seen from above",
    ratio: 1.5,
    bill: "Coffee run",
    amount: "$18.60",
    split: "split 4 ways",
  },
];

const BOTTOM: Moment[] = [
  {
    src: "/photos/road-trip-sunset.jpg",
    alt: "Friends in a convertible at sunset",
    ratio: 1.5,
    bill: "Car rental",
    amount: "$240.00",
    split: "split 4 ways",
  },
  {
    src: "/photos/dinner-overhead.jpg",
    alt: "Shared plates on a wooden table seen from above",
    ratio: 1.5,
    bill: "Sunday brunch",
    amount: "$88.50",
    split: "by dish",
  },
  {
    src: "/photos/groceries-tote.jpg",
    alt: "A woman packing fruit into a tote bag at a market",
    ratio: 0.67,
    bill: "Market haul",
    amount: "$41.12",
    split: "by item",
  },
  {
    src: "/photos/pizza-night.jpg",
    alt: "Friends sharing pizza on a living room floor",
    ratio: 1.5,
    bill: "Game night",
    amount: "$47.80",
    split: "split 4 ways",
  },
  {
    src: "/photos/road-trip-map.jpg",
    alt: "Two friends reading a paper map in a car",
    ratio: 1.5,
    bill: "Park passes",
    amount: "$35.00",
    split: "split 2 ways",
  },
];

const BEAM_DEMO = [
  { name: "Maya", net: 4210, text: "gets back $42.10" },
  { name: "Jon", net: 1580, text: "gets back $15.80" },
  { name: "You", net: -2240, text: "owe $22.40" },
  { name: "Priya", net: -3550, text: "owes $35.50" },
];

const STEPS = [
  ["Snap the receipt", "Items, tax and tip are read for you. Fix anything with a tap."],
  ["Tap who had what", "Share a dish three ways, or leave someone out of the wine."],
  ["Settle in the fewest payments", "BillSplit works out who pays whom, so nobody does the maths."],
] as const;

function Reel({
  moments,
  reverse,
  eager,
}: {
  moments: Moment[];
  reverse?: boolean;
  eager?: boolean;
}) {
  // The list is drawn twice so the loop is seamless; the copy is hidden from assistive tech.
  return (
    <div className="reel-frame">
      <div
        className={cn("reel gap-4 pr-4", reverse && "reel-reverse")}
        style={{ "--reel-duration": `${moments.length * 11}s` } as CSSProperties}
      >
        {[0, 1].map((copy) => (
          <ul key={copy} aria-hidden={copy === 1 || undefined} className="flex gap-4">
            {moments.map((m) => (
              <li
                key={m.src}
                className="relative h-56 shrink-0 overflow-hidden rounded-lg sm:h-72"
                style={{ aspectRatio: m.ratio }}
              >
                <Image
                  src={m.src}
                  alt={copy === 0 ? m.alt : ""}
                  fill
                  sizes="(min-width: 640px) 432px, 336px"
                  loading={eager ? "eager" : "lazy"}
                  className="object-cover"
                />
                <p className="absolute bottom-3 left-3 flex flex-col rounded-md bg-surface/95 px-3 py-2 text-ink shadow-[0_6px_20px_-8px_rgb(0_0_0/0.45)] backdrop-blur">
                  <span className="text-sm font-semibold">{m.bill}</span>
                  <span className="text-xs text-slate">
                    <span className="font-semibold text-ink">{m.amount}</span> {m.split}
                  </span>
                </p>
              </li>
            ))}
          </ul>
        ))}
      </div>
    </div>
  );
}

export default async function HomePage() {
  const [health, session] = await Promise.all([fetchApiHealth(), getServerSession()]);
  const primary = session
    ? { href: "/dashboard", label: "Open your groups" }
    : { href: "/signup", label: "Create a free account" };
  const max = Math.max(...BEAM_DEMO.map((p) => Math.abs(p.net)));

  return (
    <div className="min-h-screen overflow-x-clip">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5">
        <span className="flex items-center gap-2 text-lg font-semibold tracking-tight">
          <LogoMark />
          BillSplit
        </span>
        <nav className="flex items-center gap-2">
          {session ? (
            <Link href="/dashboard">
              <Button size="sm">Open app</Button>
            </Link>
          ) : (
            <>
              <Link href="/login">
                <Button size="sm" variant="ghost">
                  Sign in
                </Button>
              </Link>
              <Link href="/signup">
                <Button size="sm">Get started</Button>
              </Link>
            </>
          )}
        </nav>
      </header>

      <main>
        <section className="mx-auto grid max-w-6xl gap-8 px-5 pb-14 pt-10 sm:pt-16 lg:grid-cols-[minmax(0,1fr)_23rem] lg:items-end">
          <h1 className="text-[clamp(3.25rem,9vw,8.25rem)] whitespace-nowrap font-semibold leading-[0.88] tracking-[-0.045em]">
            <span className="rise block" style={{ animationDelay: "0ms" }}>
              Dinner.
            </span>
            <span className="rise block" style={{ animationDelay: "140ms" }}>
              Rent.
            </span>
            <span className="rise block" style={{ animationDelay: "280ms" }}>
              Road trips.
            </span>
            <span
              className="rise mt-3 block text-[0.42em] leading-tight tracking-[-0.03em] text-slate"
              style={{ animationDelay: "520ms" }}
            >
              Split it. <span className="text-ink">Square it.</span>
            </span>
          </h1>
          <div className="rise flex flex-col gap-5" style={{ animationDelay: "700ms" }}>
            <p className="text-lg leading-relaxed text-slate">
              Snap the receipt, tap who had what, and see in one line who owes whom. Built for
              roommates, trips and group dinners.
            </p>
            <div className="flex flex-wrap gap-3">
              <Link href={primary.href}>
                <Button size="lg">{primary.label}</Button>
              </Link>
              {session ? null : (
                <Link href="/login">
                  <Button size="lg" variant="secondary">
                    Sign in
                  </Button>
                </Link>
              )}
            </div>
          </div>
        </section>

        <section aria-label="Bills people split" className="flex flex-col gap-4 pb-24">
          <Reel moments={TOP} eager />
          <Reel moments={BOTTOM} reverse />
          <p className="px-5 text-center text-xs text-slate">Hover a reel to pause it.</p>
        </section>

        <section className="bg-ink text-paper">
          <div className="mx-auto grid max-w-6xl gap-12 px-5 py-24 lg:grid-cols-2 lg:items-center">
            <div className="flex flex-col gap-5">
              <h2 className="text-[clamp(2.25rem,5vw,4rem)] font-semibold leading-[0.95] tracking-[-0.035em]">
                Know where you stand in one glance.
              </h2>
              <p className="max-w-md text-lg leading-relaxed text-paper/70">
                Every balance sits on one line. Left of centre, you owe. Right of centre, you are
                owed. The longer the bar, the bigger the amount.
              </p>
            </div>
            <figure className="flex flex-col gap-4 rounded-xl bg-paper p-6 text-ink sm:p-8">
              <figcaption className="flex items-baseline justify-between gap-4">
                <span className="font-semibold">Lake house weekend</span>
                <span className="text-sm text-slate">$624.00 across 9 bills</span>
              </figcaption>
              <ul className="flex flex-col gap-3">
                {BEAM_DEMO.map((p) => (
                  <li
                    key={p.name}
                    className="grid grid-cols-[minmax(0,1fr)_45%] items-center gap-4 text-sm"
                  >
                    <span className="flex min-w-0 flex-col">
                      <span className={cn("truncate", p.name === "You" && "font-semibold")}>
                        {p.name}
                      </span>
                      <span className={cn("text-xs", p.net > 0 ? "text-credit" : "text-debit")}>
                        {p.text}
                      </span>
                    </span>
                    <span aria-hidden className="grid h-4 grid-cols-2">
                      <span className="flex justify-end border-r border-ink/40">
                        {p.net < 0 ? (
                          <span
                            className="fill-left h-full rounded-l-[3px] bg-debit"
                            style={{ width: `${(-p.net / max) * 100}%` }}
                          />
                        ) : null}
                      </span>
                      <span className="flex">
                        {p.net > 0 ? (
                          <span
                            className="fill-right h-full rounded-r-[3px] bg-credit"
                            style={{ width: `${(p.net / max) * 100}%` }}
                          />
                        ) : null}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
              <p className="rounded-md bg-surface px-4 py-3 text-sm">
                <span className="font-semibold">To settle up:</span> you pay Maya $22.40, Priya pays
                Maya $19.70 and Jon $15.80.
              </p>
            </figure>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-5 py-24">
          <h2 className="max-w-2xl text-[clamp(2rem,4.5vw,3.5rem)] font-semibold leading-[0.98] tracking-[-0.035em]">
            From receipt to settled in three steps.
          </h2>
          <ol className="mt-12 grid gap-10 border-t border-line pt-10 md:grid-cols-3">
            {STEPS.map(([title, body], i) => (
              <li key={title} className="flex flex-col gap-3">
                <span className="text-5xl font-semibold tracking-tight text-cobalt">{i + 1}</span>
                <h3 className="text-xl font-semibold">{title}</h3>
                <p className="leading-relaxed text-slate">{body}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="relative isolate flex min-h-[34rem] items-end overflow-hidden">
          <Image
            src="/photos/campfire-night.jpg"
            alt="Friends around a campfire under a starry desert sky"
            fill
            sizes="100vw"
            className="-z-10 object-cover object-[50%_70%]"
          />
          <div
            aria-hidden
            className="absolute inset-0 -z-10 bg-gradient-to-t from-black/85 via-black/45 to-black/10"
          />
          <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-5 py-16 text-white">
            <h2 className="max-w-3xl text-[clamp(2.5rem,6vw,5.5rem)] font-semibold leading-[0.92] tracking-[-0.04em]">
              Go on the trip. Sort the money later.
            </h2>
            <p className="max-w-lg text-lg leading-relaxed text-white/80">
              Friends without an account can still be in the group. Their share waits for them until
              they join.
            </p>
            <div>
              <Link href={primary.href}>
                <Button size="lg" className="bg-white text-black hover:bg-white/90 dark:text-black">
                  {primary.label}
                </Button>
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="mx-auto flex max-w-6xl flex-wrap justify-between gap-3 px-5 py-8 text-xs text-slate">
        <span>
          Photos from{" "}
          <a href="https://www.pexels.com" className="underline underline-offset-2 hover:text-ink">
            Pexels
          </a>
          .
        </span>
        <span>{health.ok ? `api ${health.data.version}` : `api unreachable: ${health.error}`}</span>
      </footer>
    </div>
  );
}
