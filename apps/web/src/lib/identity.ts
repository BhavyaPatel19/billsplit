/**
 * Colour and initials for people and groups. Identity uses the series colours only: red and
 * green stay reserved for money owed and owed back.
 */

/** Vivid series slots in a fixed order (slate, s6, is left out: it reads as "disabled"). */
export const TONES = [
  { solid: "bg-s1 text-white", soft: "bg-s1/14 text-s1", ring: "ring-s1/30" },
  { solid: "bg-s2 text-white", soft: "bg-s2/14 text-s2", ring: "ring-s2/30" },
  { solid: "bg-s3 text-white", soft: "bg-s3/14 text-s3", ring: "ring-s3/30" },
  { solid: "bg-s4 text-white", soft: "bg-s4/14 text-s4", ring: "ring-s4/30" },
  { solid: "bg-s5 text-white", soft: "bg-s5/14 text-s5", ring: "ring-s5/30" },
  { solid: "bg-s7 text-white", soft: "bg-s7/14 text-s7", ring: "ring-s7/30" },
  { solid: "bg-s8 text-white", soft: "bg-s8/14 text-s8", ring: "ring-s8/30" },
] as const;
export type Tone = (typeof TONES)[number];

/** The i-th tone, wrapping. People get theirs from their position in the group. */
export function toneAt(i: number): Tone {
  return TONES[((i % TONES.length) + TONES.length) % TONES.length]!;
}

/**
 * A group member's avatar: their name, and the tone of their place in the group, so the same
 * person has the same colour on every page of that group. Null for someone no longer listed.
 */
export function memberAvatar(
  participants: readonly { id: string; displayName: string }[],
  id: string,
): { name: string; tone: Tone } | null {
  const i = participants.findIndex((p) => p.id === id);
  return i < 0 ? null : { name: participants[i]!.displayName, tone: toneAt(i) };
}

/** A stable tone for an id (a group): the same group is the same colour everywhere. */
export function toneFor(id: string): Tone {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return toneAt(Math.abs(h));
}

/** "Arnav Shah" -> "AS", "lorenzo 4106" -> "L4", "parshva" -> "PA", "" -> "?". */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1) {
    const chars = [...words[0]!];
    return (chars[0]! + (chars[1] ?? "")).toUpperCase();
  }
  return ([...words[0]!][0]! + [...words[words.length - 1]!][0]!).toUpperCase();
}
