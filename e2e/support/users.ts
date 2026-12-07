import { randomBytes } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import { linkFromEmail } from "./mailpit";

export interface TestUser {
  name: string;
  email: string;
  password: string;
}

/** A fresh user per run; the random password also passes the breached-password check. */
export function newUser(name: string): TestUser {
  const id = randomBytes(5).toString("hex");
  return {
    name,
    email: `${name.toLowerCase()}.${id}@e2e.example.com`,
    password: `e2e-${randomBytes(12).toString("base64url")}`,
  };
}

/**
 * Signs up through the form, then opens the verification link from Mailpit, which signs the user
 * in and lands on `/dashboard` (or the page given as `next` when the sign-up page had one).
 */
export async function signUpAndVerify(page: Page, user: TestUser, signupUrl = "/signup") {
  await page.goto(signupUrl);
  await page.getByLabel("Name").fill(user.name);
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password").fill(user.password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Check your inbox" })).toBeVisible();

  await page.goto(await linkFromEmail(user.email, /verify/i));
}

export async function signInWithPassword(page: Page, user: TestUser) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password").fill(user.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}
