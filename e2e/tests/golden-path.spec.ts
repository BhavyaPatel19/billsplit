import { expect, test, type Page } from "@playwright/test";
import { newUser, signUpAndVerify } from "../support/users";

/**
 * The whole product in one story: Alice signs up and starts a group, Bob joins with an invite,
 * Alice scans the sample bistro receipt (fixture OCR, no API key), Casey claims her drink through
 * the claim link without an account, Alice splits the rest by tapping people, and everyone
 * settles up until the balances are zero.
 *
 * Sample "Dinner at Corner Bistro": pizza $18.00, 2 × pasta $33.00, 2 × water $9.00,
 * tax $5.40 and tip $10.80 shared in proportion, total $76.20.
 *   Alice (pizza) $22.86, Bob (pasta) $41.91, Casey (water) $11.43.
 */
test("sign up, group, invite, receipt, claims, split, settle", async ({ page, browser }) => {
  const alice = newUser("Alice");
  const bob = newUser("Bob");
  const bobContext = await browser.newContext();
  const guestContext = await browser.newContext();
  const bobPage = await bobContext.newPage();
  const guestPage = await guestContext.newPage();

  /** One row of the Balances card, e.g. ("Bob", "owes $41.91"). */
  const balanceRow = (p: Page, who: string, amount: string) =>
    p.getByRole("listitem").filter({ hasText: who }).filter({ hasText: amount });
  /** One suggested payment with its "Mark as paid" button, e.g. "Bob → You $41.91". */
  const transferRow = (p: Page, from: string, to: string) =>
    p
      .getByRole("listitem")
      // Avatars put initials into the row's text, so match the two names in order, not at the start.
      .filter({ hasText: new RegExp(`\\b${from}\\b.*\\b${to}\\b`) })
      .filter({ has: p.getByRole("button", { name: "Mark as paid" }) });

  await test.step("Alice signs up and verifies her email", async () => {
    await signUpAndVerify(page, alice);
    await expect(page).toHaveURL(/\/dashboard/);
  });

  let groupUrl = "";
  await test.step("Alice creates a group", async () => {
    await page.getByRole("button", { name: "New group" }).click();
    await page.getByLabel("Group name").fill("Bistro night");
    await page.getByRole("button", { name: "Create" }).click();
    await expect(page).toHaveURL(/\/groups\/[0-9a-f-]{36}$/);
    await expect(page.getByRole("heading", { name: "Bistro night" })).toBeVisible();
    groupUrl = new URL(page.url()).pathname;
  });

  await test.step("Bob joins with an invite link", async () => {
    await page.getByRole("button", { name: "More options" }).click();
    await page.getByRole("menuitem", { name: "Invite link" }).click();
    const inviteUrl = await page.getByText(/\/join\//).innerText();

    await bobPage.goto(inviteUrl);
    await expect(bobPage.getByRole("heading", { name: "Join Bistro night" })).toBeVisible();
    await bobPage.getByRole("button", { name: "Create an account to join" }).click();
    await expect(bobPage).toHaveURL(/\/signup\?next=/);
    await signUpAndVerify(bobPage, bob, bobPage.url());

    // The verification link signs Bob in and returns him to the invite.
    await bobPage.getByRole("button", { name: "Join the group" }).click();
    await expect(bobPage).toHaveURL(new RegExp(`${groupUrl}$`));
    await expect(bobPage.getByRole("heading", { name: "Bistro night" })).toBeVisible();
  });

  await test.step("Alice scans the sample receipt and OCR finishes", async () => {
    await page.reload();
    await expect(page.getByRole("listitem").filter({ hasText: "Bob" }).first()).toBeVisible();
    await page.getByRole("button", { name: "Dinner at Corner Bistro" }).click();
    const receipt = page.getByRole("listitem").filter({ hasText: "Corner Bistro" });
    await expect(receipt.getByText("Ready")).toBeVisible({ timeout: 30_000 });
    await expect(receipt).toContainText("$76.20");
    await receipt.getByRole("link", { name: "Review" }).click();
    await expect(page.getByRole("heading", { name: "Review receipt" })).toBeVisible();
  });

  await test.step("Casey claims her drink through the claim link, no account", async () => {
    await page.getByRole("button", { name: "Get a link to share" }).click();
    const claimUrl = await page.getByLabel("Claim link").inputValue();
    expect(claimUrl).toContain("/claim/");

    await guestPage.goto(claimUrl);
    await guestPage.getByLabel("Your name").fill("Casey");
    await guestPage.getByRole("button", { name: "Continue" }).click();
    await expect(guestPage.getByText("Tapping as")).toContainText("Casey");
    const water = guestPage.getByRole("button", { name: /Sparkling Water/ });
    await water.click();
    await expect(water).toHaveAttribute("aria-pressed", "true");
    await expect(guestPage.getByText(/, Saved/)).toBeVisible();

    // The host sees the claim arrive live.
    await expect(page.getByText("1 of 3 lines claimed")).toBeVisible();
    await expect(page.getByText("Casey, 1 item")).toBeVisible();
  });

  await test.step("Alice reviews and splits the items by tapping people", async () => {
    await page.getByRole("button", { name: "Split items" }).click();
    await expect(
      page.getByText("1 of 3 lines start with the people who claimed them"),
    ).toBeVisible();

    // Lines follow the receipt: pizza, pasta, water. Water already starts with Casey.
    await page.getByRole("button", { name: "Just me" }).nth(0).click();
    await page.getByRole("button", { name: "You", exact: true }).nth(1).click();
    await page.getByRole("button", { name: "Casey", exact: true }).nth(1).click();
    await expect(page.getByRole("button", { name: "Bob", exact: true }).nth(1)).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    const summary = page.getByRole("listitem");
    await expect(summary.filter({ hasText: "You" }).filter({ hasText: "$22.86" })).toBeVisible();
    await expect(summary.filter({ hasText: "Bob" }).filter({ hasText: "$41.91" })).toBeVisible();
    await expect(summary.filter({ hasText: "Casey" }).filter({ hasText: "$11.43" })).toBeVisible();

    await page.getByRole("button", { name: "Save expense" }).click();
    await expect(page).toHaveURL(/\/expenses\/[0-9a-f-]{36}$/);
  });

  await test.step("balances show who owes whom", async () => {
    await page.goto(groupUrl);
    await expect(balanceRow(page, "You", "gets back $53.34")).toBeVisible();
    await expect(balanceRow(page, "Bob", "owes $41.91")).toBeVisible();
    await expect(balanceRow(page, "Casey", "owes $11.43")).toBeVisible();
  });

  await test.step("Bob pays Alice and marks it paid", async () => {
    await bobPage.goto(groupUrl);
    await expect(balanceRow(bobPage, "You", "owes $41.91")).toBeVisible();
    const transfer = transferRow(bobPage, "You", "Alice");
    await expect(transfer).toContainText("$41.91");
    await transfer.getByRole("button", { name: "Mark as paid" }).click();
    await expect(balanceRow(bobPage, "You", "$0.00")).toBeVisible();
  });

  await test.step("Alice records Casey's payment and everyone is settled", async () => {
    await page.reload();
    const transfer = transferRow(page, "Casey", "You");
    await expect(transfer).toContainText("$11.43");
    await transfer.getByRole("button", { name: "Mark as paid" }).click();

    await expect(page.getByText("Everyone is settled up.")).toBeVisible();
    for (const who of ["You", "Bob", "Casey"]) {
      await expect(balanceRow(page, who, "$0.00")).toBeVisible();
    }
    await bobPage.reload();
    await expect(bobPage.getByText("Everyone is settled up.")).toBeVisible();
  });

  await bobContext.close();
  await guestContext.close();
});
