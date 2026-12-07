import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, describe, expect, it } from "vitest";
import { initErrorTracking, noopErrorTracker } from "../src/node.js";

describe("initErrorTracking", () => {
  it("does nothing without a DSN", async () => {
    for (const dsn of [undefined, ""]) {
      const tracker = await initErrorTracking({
        dsn,
        service: "api",
        environment: "test",
        release: "t",
      });
      expect(tracker).toBe(noopErrorTracker);
      expect(tracker.enabled).toBe(false);
      tracker.captureException(new Error("ignored"), { requestId: "r" });
      await tracker.flush();
    }
  });

  describe("with a DSN", () => {
    // A stand-in for Sentry's ingest endpoint on localhost: records every envelope it receives.
    const envelopes: string[] = [];
    let server: Server;

    afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

    it("sends scrubbed errors tagged with the request id", async () => {
      server = createServer((req, res) => {
        const chunks: Buffer[] = [];
        req.on("data", (c: Buffer) => chunks.push(c));
        req.on("end", () => {
          envelopes.push(Buffer.concat(chunks).toString("utf8"));
          res.writeHead(200).end("{}");
        });
      });
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      const { port } = server.address() as AddressInfo;

      const tracker = await initErrorTracking({
        dsn: `http://publickey@127.0.0.1:${port}/1`,
        service: "worker",
        environment: "test",
        release: "abc123",
      });
      expect(tracker.enabled).toBe(true);
      // Built at run time: the SDK sends source lines around each frame, which would contain a
      // literal address even though the error message itself is scrubbed.
      const email = ["ana", "example.com"].join("@");
      tracker.captureException(new Error(`no account for ${email}`), {
        requestId: "req-42",
      });
      await tracker.flush(5000);

      const sent = envelopes.join("\n");
      expect(sent).toContain('"request_id":"req-42"');
      expect(sent).toContain('"service":"worker"');
      expect(sent).toContain('"release":"abc123"');
      expect(sent).toContain("no account for [email]");
      expect(sent).not.toContain(email);
    });
  });
});
