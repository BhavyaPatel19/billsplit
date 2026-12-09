"use client";

import { passkeyClient } from "@better-auth/passkey/client";
import { twoFactorClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

// Same origin: the browser talks to /api/auth, which Next (dev) or Caddy (prod) forwards to the API.
// The login form handles the two-factor step itself (it reads `twoFactorRedirect`), so the
// plugin needs no redirect callback.
export const authClient = createAuthClient({
  basePath: "/api/auth",
  plugins: [twoFactorClient(), passkeyClient()],
});

export const { useSession } = authClient;
