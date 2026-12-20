import { describe, expect, it } from "vitest";
import { activeTab, addHref, groupIdFromPath, groupTabFromPath } from "./shell";

describe("groupIdFromPath", () => {
  it.each([
    ["/groups/abc", "abc"],
    ["/groups/abc/summary", "abc"],
    ["/groups/abc/expenses/e1", "abc"],
    ["/groups/new", null],
    ["/dashboard", null],
    ["/groupsabc", null],
  ])("%s -> %s", (path, id) => {
    expect(groupIdFromPath(path)).toBe(id);
  });
});

describe("activeTab", () => {
  it.each([
    ["/dashboard", "home"],
    ["/groups/abc/insights", "home"],
    ["/settings", "you"],
    ["/settings/devices", "you"],
    ["/invite/xyz", null],
  ])("%s -> %s", (path, tab) => {
    expect(activeTab(path)).toBe(tab);
  });
});

describe("addHref", () => {
  it("adds to the group you are in", () => {
    expect(addHref("/groups/abc/summary", ["x", "y"])).toBe("/groups/abc/expenses/new");
  });
  it("goes straight to your only group", () => {
    expect(addHref("/dashboard", ["only"])).toBe("/groups/only/expenses/new");
  });
  it("asks when there are several groups, or none", () => {
    expect(addHref("/dashboard", ["x", "y"])).toBeNull();
    expect(addHref("/settings", [])).toBeNull();
  });
});

describe("groupTabFromPath", () => {
  it.each([
    ["/groups/abc", "expenses"],
    ["/groups/abc/", "expenses"],
    ["/groups/abc/summary", "summary"],
    ["/groups/abc/ask", "ask"],
    ["/groups/abc/insights", "insights"],
    ["/groups/abc/report", "report"],
    ["/groups/abc/search", null],
    ["/groups/abc/expenses/e1", null],
    ["/groups/new", null],
    ["/dashboard", null],
  ])("%s -> %s", (path, tab) => {
    expect(groupTabFromPath(path)).toBe(tab);
  });
});
