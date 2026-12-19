import { describe, expect, it } from "vitest";
import { TONES, initials, toneAt, toneFor } from "./identity";

describe("initials", () => {
  it("takes first and last word", () => {
    expect(initials("Arnav Shah")).toBe("AS");
    expect(initials("Meet Kumar Parikh")).toBe("MP");
    expect(initials("lorenzo 4106")).toBe("L4");
  });
  it("takes two letters of a single word, and copes with empty names", () => {
    expect(initials("parshva")).toBe("PA");
    expect(initials("Å")).toBe("Å");
    expect(initials("   ")).toBe("?");
  });
});

describe("tones", () => {
  it("wraps by position, including negatives", () => {
    expect(toneAt(0)).toBe(TONES[0]);
    expect(toneAt(TONES.length)).toBe(TONES[0]);
    expect(toneAt(-1)).toBe(TONES[TONES.length - 1]);
  });
  it("gives an id the same tone every time, and spreads ids across tones", () => {
    const id = "c1881b7e-dd7c-4b45-9b92-a3bca154d5af";
    expect(toneFor(id)).toBe(toneFor(id));
    const seen = new Set(
      Array.from({ length: 40 }, (_, i) => toneFor(`group-${i}-${i * 7919}`).solid),
    );
    expect(seen.size).toBeGreaterThan(4);
  });
  it("never uses the money colours", () => {
    expect(JSON.stringify(TONES)).not.toMatch(/credit|debit/);
  });
});
