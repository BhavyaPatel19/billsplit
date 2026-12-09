// k6 smoke load test: a few virtual users for about a minute against a running stack.
//
//   docker run --rm --network host -v "$PWD/e2e/load:/load:ro" grafana/k6:2.4.0 run /load/smoke.js
//
//   BASE_URL      where requests go, through the web origin (default http://localhost:3000)
//   ORIGIN        Origin header for auth calls, the API's APP_URL (default BASE_URL)
//   MAILPIT_URL   Mailpit API, to verify the test user's email (default http://localhost:8025)
//
// Each iteration: health check, password sign-in, the group list and one group's balances.
// Needs the stack's rate limits off (RATE_LIMITS_ENABLED=false): every VU signs in from one IP.
import { check, fail, sleep } from "k6";
import { randomBytes } from "k6/crypto";
import http from "k6/http";

const BASE_URL = (__ENV.BASE_URL || "http://localhost:3000").replace(/\/$/, "");
const ORIGIN = __ENV.ORIGIN || BASE_URL;
const MAILPIT_URL = (__ENV.MAILPIT_URL || "http://localhost:8025").replace(/\/$/, "");

export const options = {
  scenarios: {
    smoke: {
      executor: "constant-vus",
      vus: Number(__ENV.VUS || 5),
      duration: __ENV.DURATION || "1m",
    },
  },
  thresholds: {
    http_req_duration: ["p(95)<500"],
    http_req_failed: ["rate<0.01"],
    checks: ["rate>0.99"],
  },
};

const json = { headers: { "content-type": "application/json", origin: ORIGIN } };

/** Random hex string from a cryptographic source, for the throwaway user's email and password. */
function randomHex(bytes) {
  return Array.from(new Uint8Array(randomBytes(bytes)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

/** One verified user who owns one group, shared by every VU. */
export function setup() {
  const id = randomHex(12);
  const user = {
    name: "Load",
    email: `load.${id}@e2e.example.com`,
    password: `k6-smoke-${id}-pass`,
  };

  const signUp = http.post(`${BASE_URL}/api/auth/sign-up/email`, JSON.stringify(user), json);
  if (signUp.status !== 200) fail(`sign-up returned ${signUp.status}: ${signUp.body}`);

  // Wait for the verification email, then open its link (with our base URL, which may differ
  // from the APP_URL inside the link when k6 runs in a container).
  let token = null;
  for (let i = 0; i < 40 && !token; i++) {
    const search = http.get(
      `${MAILPIT_URL}/api/v1/search?query=${encodeURIComponent(`to:"${user.email}"`)}`,
    );
    const messages = search.status === 200 ? search.json("messages") : [];
    if (messages && messages.length > 0) {
      const message = http.get(`${MAILPIT_URL}/api/v1/message/${messages[0].ID}`);
      const match = /[?&]token=([^&\s]+)/.exec(message.json("Text"));
      token = match ? match[1] : null;
    }
    if (!token) sleep(0.5);
  }
  if (!token) fail("no verification email in Mailpit");
  const verify = http.get(`${BASE_URL}/api/auth/verify-email?token=${token}`, { redirects: 0 });
  if (verify.status >= 400) fail(`verify-email returned ${verify.status}`);

  signIn(user);
  const group = http.post(
    `${BASE_URL}/api/groups`,
    JSON.stringify({ name: "Load test", currency: "USD" }),
    json,
  );
  if (group.status !== 201 && group.status !== 200) {
    fail(`create group returned ${group.status}: ${group.body}`);
  }
  return { user, groupId: group.json("id") };
}

function signIn(user) {
  return http.post(
    `${BASE_URL}/api/auth/sign-in/email`,
    JSON.stringify({ email: user.email, password: user.password }),
    { ...json, tags: { name: "sign-in" } },
  );
}

export default function ({ user, groupId }) {
  const health = http.get(`${BASE_URL}/api/healthz`, { tags: { name: "healthz" } });
  check(health, { "healthz 200": (r) => r.status === 200 });

  // A fresh jar per iteration, so every iteration really signs in.
  http.cookieJar().clear(BASE_URL);
  const session = signIn(user);
  check(session, { "sign-in 200": (r) => r.status === 200 });

  const groups = http.get(`${BASE_URL}/api/groups`, { tags: { name: "groups" } });
  check(groups, {
    "groups 200": (r) => r.status === 200,
    "groups lists the test group": (r) => r.body.includes(groupId),
  });

  const balances = http.get(`${BASE_URL}/api/groups/${groupId}/balances`, {
    tags: { name: "balances" },
  });
  check(balances, { "balances 200": (r) => r.status === 200 });

  sleep(1);
}
