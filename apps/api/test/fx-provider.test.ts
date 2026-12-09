import { describe, expect, it } from "vitest";
import { FrankfurterFxProvider, FxUnavailableError, FxUnsupportedError } from "../src/fx.js";

/** A provider whose fetch is a stub: these tests never touch the network. */
function provider(respond: (url: URL) => Response | Promise<Response>) {
  const urls: URL[] = [];
  const fetchStub = ((input: URL) => {
    urls.push(input);
    return Promise.resolve(respond(input));
  }) as unknown as typeof fetch;
  return { p: new FrankfurterFxProvider("https://fx.test/v1/", { fetch: fetchStub }), urls };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("FrankfurterFxProvider", () => {
  it("asks for the day and pair and returns an exact decimal rate", async () => {
    const { p, urls } = provider(() =>
      json({ amount: 1, base: "EUR", date: "2026-12-04", rates: { USD: 1.0801 } }),
    );
    await expect(p.rate("EUR", "USD", "2026-12-06")).resolves.toEqual({
      rate: "1.0801",
      asOf: "2026-12-04",
    });
    expect(urls[0]?.toString()).toBe("https://fx.test/v1/2026-12-06?from=EUR&to=USD");
  });

  it("reports a currency it does not publish as unsupported", async () => {
    const { p } = provider(() => json({ message: "not found" }, 404));
    await expect(p.rate("EUR", "VND", "2026-12-06")).rejects.toBeInstanceOf(FxUnsupportedError);
  });

  it.each([
    ["a server error", () => json({}, 502)],
    ["an unexpected body", () => json({ rates: { USD: "1.08" }, date: "2026-12-04" })],
    ["a missing date", () => json({ rates: { USD: 1.08 } })],
    ["a zero rate", () => json({ rates: { USD: 0 }, date: "2026-12-04" })],
    ["a negative rate", () => json({ rates: { USD: -1 }, date: "2026-12-04" })],
    ["HTML", () => new Response("<html>", { status: 200 })],
  ])("treats %s as unavailable", async (_name, respond) => {
    const { p } = provider(respond);
    await expect(p.rate("EUR", "USD", "2026-12-06")).rejects.toBeInstanceOf(FxUnavailableError);
  });

  it("treats a network failure as unavailable", async () => {
    const { p } = provider(() => Promise.reject(new TypeError("fetch failed")));
    await expect(p.rate("EUR", "USD", "2026-12-06")).rejects.toBeInstanceOf(FxUnavailableError);
  });
});
