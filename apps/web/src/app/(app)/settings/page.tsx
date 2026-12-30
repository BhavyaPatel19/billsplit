import { Bell, ShieldCheck, UserRound } from "lucide-react";
import { notFound } from "next/navigation";
import { NotificationPrefsSchema } from "@billsplit/contracts";
import { serverApi } from "@/lib/server-api";
import { getServerSession } from "@/lib/session";
import { AccountSettings } from "./account-settings";
import { NotificationSettings } from "./notification-settings";
import { SecuritySettings } from "./security-settings";

export const metadata = { title: "Settings · BillSplit" };

const SECTIONS = [
  { id: "notifications", label: "Notifications", Icon: Bell, bg: "bg-s2" },
  { id: "security", label: "Sign-in and security", Icon: ShieldCheck, bg: "bg-s1" },
  { id: "account", label: "Devices and data", Icon: UserRound, bg: "bg-s6" },
] as const;

export default async function SettingsPage() {
  const [prefs, session] = await Promise.all([
    serverApi("/me/notifications", NotificationPrefsSchema),
    getServerSession(),
  ]);
  if (!prefs || !session) notFound();
  const { name, email } = session.user;
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");

  return (
    <div className="grid grid-cols-1 gap-10 lg:grid-cols-[15rem_minmax(0,1fr)]">
      {/* Like a phone's settings: who you are on top, then a short list of places to go. */}
      <aside className="flex flex-col gap-6 lg:sticky lg:top-8 lg:self-start">
        <h1 className="text-4xl font-semibold tracking-[-0.03em]">Settings</h1>
        <div className="flex items-center gap-3 rounded-lg bg-surface p-3 ring-1 ring-line">
          <span
            aria-hidden
            className="flex size-11 shrink-0 items-center justify-center rounded-full bg-ink text-sm font-semibold text-paper"
          >
            {initials}
          </span>
          <span className="flex min-w-0 flex-col">
            <span className="truncate font-semibold">{name}</span>
            <span className="truncate text-xs text-slate">{email}</span>
          </span>
        </div>
        <nav aria-label="Settings sections">
          <ul className="flex flex-col overflow-hidden rounded-lg bg-surface ring-1 ring-line">
            {SECTIONS.map(({ id, label, Icon, bg }) => (
              <li key={id} className="border-b border-line last:border-0">
                <a
                  href={`#${id}`}
                  className="flex items-center gap-3 px-3 py-2.5 text-sm hover:bg-paper focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-cobalt"
                >
                  <span
                    aria-hidden
                    className={`flex size-7 items-center justify-center rounded-md text-white ${bg}`}
                  >
                    <Icon className="size-4" />
                  </span>
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </aside>

      <div className="flex flex-col gap-12">
        <section id="notifications" className="flex scroll-mt-8 flex-col gap-4">
          <h2 className="text-2xl font-semibold tracking-tight">Notifications</h2>
          <NotificationSettings initial={prefs} />
        </section>
        <section id="security" className="flex scroll-mt-8 flex-col gap-4">
          <h2 className="text-2xl font-semibold tracking-tight">Sign-in and security</h2>
          <SecuritySettings />
        </section>
        <section id="account" className="flex scroll-mt-8 flex-col gap-4">
          <h2 className="text-2xl font-semibold tracking-tight">Devices and data</h2>
          <AccountSettings />
        </section>
      </div>
    </div>
  );
}
