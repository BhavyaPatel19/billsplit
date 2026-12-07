import { expect, test } from "@playwright/test";
import { totp } from "../support/totp";
import { newUser, signInWithPassword, signUpAndVerify } from "../support/users";

/**
 * Two-factor and passkeys. A CDP virtual authenticator stands in for Touch ID / a security key,
 * so WebAuthn runs headless. Its credentials outlive cleared cookies, like a real device.
 */
test("two-factor with a backup code, then a passkey sign-in", async ({ page, context }) => {
  const dana = newUser("Dana");

  const cdp = await context.newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });

  await signUpAndVerify(page, dana);
  await expect(page).toHaveURL(/\/dashboard/);

  let backupCodes: string[] = [];
  await test.step("turn on two-factor in Settings", async () => {
    await page.goto("/settings");
    await page.getByRole("button", { name: "Set up two-factor" }).click();
    await page.getByLabel("Your password").fill(dana.password);
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByRole("img", { name: /QR code/ })).toBeVisible();

    const secret = await page
      .getByText(/Can.t scan/)
      .locator("code")
      .innerText();
    await page.getByLabel(/6-digit code/).fill(totp(secret.replace(/\s+/g, "")));
    await page.getByRole("button", { name: "Turn on" }).click();

    const list = page.getByRole("list", { name: "Backup codes" });
    await expect(list.getByRole("listitem").first()).toBeVisible();
    backupCodes = await list.getByRole("listitem").allInnerTexts();
    expect(backupCodes.length).toBeGreaterThanOrEqual(5);
    await page.getByRole("button", { name: "I saved them" }).click();
    await expect(page.getByText("On", { exact: true })).toBeVisible();
  });

  await test.step("add a passkey", async () => {
    await page.getByRole("button", { name: "Add a passkey" }).click();
    await expect(page.getByText(/^Passkey on /)).toBeVisible();
  });

  await test.step("password sign-in asks for a code; a backup code gets in", async () => {
    await context.clearCookies();
    await signInWithPassword(page, dana);
    await expect(page.getByText("One more step")).toBeVisible();

    await page.getByLabel("Code").fill("000000");
    await page.getByRole("button", { name: "Verify" }).click();
    await expect(page.getByText(/did not match/)).toBeVisible();

    await page.getByRole("button", { name: "Use a backup code" }).click();
    await page.getByLabel("Backup code").fill(backupCodes[0]!);
    await page.getByRole("button", { name: "Verify" }).click();
    await expect(page).toHaveURL(/\/dashboard/);
  });

  await test.step("the same backup code does not work twice", async () => {
    await context.clearCookies();
    await signInWithPassword(page, dana);
    await page.getByRole("button", { name: "Use a backup code" }).click();
    await page.getByLabel("Backup code").fill(backupCodes[0]!);
    await page.getByRole("button", { name: "Verify" }).click();
    await expect(page.getByText(/Each code works once/)).toBeVisible();
  });

  await test.step("sign in with the passkey alone", async () => {
    await context.clearCookies();
    await page.goto("/login");
    await page.getByRole("button", { name: "Sign in with a passkey" }).click();
    await expect(page).toHaveURL(/\/dashboard/);
  });
});
