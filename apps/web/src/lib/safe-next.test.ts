import { describe, expect, it } from "vitest";
import { safeNext } from "./safe-next";

describe("safeNext", () => {
  it("keeps same-site paths with queries and fragments", () => {
    expect(safeNext("/groups/abc?tab=1#x", "/d")).toBe("/groups/abc?tab=1#x");
    expect(safeNext("/dashboard", "/d")).toBe("/dashboard");
  });

  it("rejects anything that could leave the site", () => {
    for (const bad of [
      "//evil.com",
      "/\\evil.com",
      "/\\/evil.com",
      "/\t/evil.com",
      "/\n/evil.com",
      "https://evil.com",
      "javascript:alert(1)",
      "evil.com",
      "",
    ]) {
      expect(safeNext(bad, "/d")).toBe("/d");
    }
    expect(safeNext(null, "/d")).toBe("/d");
    expect(safeNext(undefined, "/d")).toBe("/d");
  });
});
