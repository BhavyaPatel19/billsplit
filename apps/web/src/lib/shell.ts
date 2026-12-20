/**
 * Path logic for the app shell: which tab is current, and where "+ Add" goes.
 */

export type ShellTab = "home" | "you" | null;

const NOT_A_GROUP = new Set(["new"]);

/** The group a path is inside, as "/groups/<id>/..." gives it, or null. */
export function groupIdFromPath(pathname: string): string | null {
  const m = /^\/groups\/([^/?#]+)/.exec(pathname);
  if (!m) return null;
  const id = decodeURIComponent(m[1]!);
  return NOT_A_GROUP.has(id) ? null : id;
}

/** The bottom tab a path belongs to. Group pages count as Home: you reach them from there. */
export function activeTab(pathname: string): ShellTab {
  if (pathname === "/settings" || pathname.startsWith("/settings/")) return "you";
  if (pathname === "/dashboard" || pathname.startsWith("/dashboard/")) return "home";
  if (groupIdFromPath(pathname)) return "home";
  return null;
}

/**
 * Where "+ Add" leads: straight to a new expense inside a group, otherwise null, which means
 * "ask which group" (or, with exactly one group, go to it).
 */
export function addHref(pathname: string, groupIds: readonly string[] = []): string | null {
  const id = groupIdFromPath(pathname) ?? (groupIds.length === 1 ? groupIds[0]! : null);
  return id ? `/groups/${encodeURIComponent(id)}/expenses/new` : null;
}
