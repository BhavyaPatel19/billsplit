import { Writable } from "node:stream";
import { Hono } from "hono";
import { requestId } from "hono/request-id";
import pino from "pino";
import { describe, expect, it } from "vitest";
import { requestLog } from "../src/middleware/request-log.js";

function setup() {
  const lines: Record<string, unknown>[] = [];
  const sink = new Writable({
    write(chunk: Buffer, _enc, done) {
      lines.push(JSON.parse(chunk.toString("utf8")) as Record<string, unknown>);
      done();
    },
  });
  const logger = pino({ level: "info" }, sink);
  const app = new Hono().basePath("/api");
  app.use(requestId());
  app.use(requestLog(logger));
  app.post("/claim-links/:token/guests", (c) => c.json({ ok: true }, 201));
  app.get("/boom", (c) => c.json({ error: "internal_error" }, 500));
  // Registered last but matching everything, like the session middleware in app.ts.
  app.use("*", (_c, next) => next());
  return { app, lines };
}

describe("request log", () => {
  it("logs id, method, redacted path, route, status and latency, and nothing else", async () => {
    const { app, lines } = setup();
    const res = await app.request("/api/claim-links/s3cr3t-token/guests?ref=mail", {
      method: "POST",
      headers: {
        "x-request-id": "caller-id-1",
        cookie: "billsplit.session_token=abc",
        authorization: "Bearer xyz",
        "content-type": "application/json",
      },
      body: JSON.stringify({ name: "Ana", email: "ana@example.com" }),
    });
    expect(res.status).toBe(201);
    expect(res.headers.get("x-request-id")).toBe("caller-id-1");

    expect(lines).toHaveLength(1);
    const line = lines[0]!;
    expect(line).toMatchObject({
      level: 30,
      msg: "request",
      requestId: "caller-id-1",
      method: "POST",
      path: "/api/claim-links/:token/guests",
      route: "/api/claim-links/:token/guests",
      status: 201,
    });
    expect(typeof line.durationMs).toBe("number");
    const raw = JSON.stringify(line);
    for (const secret of ["s3cr3t-token", "ref=mail", "session_token", "Bearer", "ana@example"]) {
      expect(raw).not.toContain(secret);
    }
  });

  it("generates a request id when the caller sends none or an unsafe one", async () => {
    const { app, lines } = setup();
    const res = await app.request("/api/boom", { headers: { "x-request-id": "bad id <script>" } });
    const id = res.headers.get("x-request-id");
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(lines[0]).toMatchObject({ requestId: id, route: "/api/boom", status: 500, level: 40 });
  });
});
