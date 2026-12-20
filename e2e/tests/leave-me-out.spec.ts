import { expect, test } from "@playwright/test";
import { newUser, signUpAndVerify } from "../support/users";

/**
 * Bob is charged half of an olive oil he never used. He asks to be left out from the expense
 * page, Alice sees the request on her dashboard and takes him off, and the bill is split again
 * without him: Alice now carries all of it, so neither owes the other anything for it.
 */
test("ask to be left out of an expense, and the payer takes you off", async ({ page, browser }) => {
  const alice = newUser("Alice");
  const bob = newUser("Bob");
  const bobContext = await browser.newContext();
  const bobPage = await bobContext.newPage();

  let groupPath = "";
  let expensePath = "";

  await test.step("Alice starts a group and Bob joins", async () => {
    await signUpAndVerify(page, alice);
    await page.getByRole("button", { name: "New group" }).click();
    await page.getByLabel("Group name").fill("Lorenzo");
    await page.getByRole("button", { name: "Create" }).click();
    await expect(page).toHaveURL(/\/groups\/[0-9a-f-]{36}$/);
    groupPath = new URL(page.url()).pathname;

    await page.getByRole("button", { name: "More options" }).click();
    await page.getByRole("menuitem", { name: "Invite link" }).click();
    const inviteUrl = await page.getByText(/\/join\//).innerText();
    await bobPage.goto(inviteUrl);
    await bobPage.getByRole("button", { name: "Create an account to join" }).click();
    await expect(bobPage).toHaveURL(/\/signup\?next=/);
    await signUpAndVerify(bobPage, bob, bobPage.url());
    await bobPage.getByRole("button", { name: "Join the group" }).click();
    await expect(bobPage).toHaveURL(new RegExp(`${groupPath}$`));
  });

  await test.step("Alice adds the olive oil, split between them", async () => {
    // Set up through the API: adding expenses through the form is covered by the golden path.
    const group = (await (await page.request.get(`/api${groupPath}`)).json()) as {
      id: string;
      myParticipantId: string;
      participants: { id: string; displayName: string }[];
    };
    const bobId = group.participants.find((p) => p.displayName === "Bob")!.id;
    const res = await page.request.post(`/api/groups/${group.id}/expenses`, {
      data: {
        description: "Olive oil Target",
        payerId: group.myParticipantId,
        items: [
          {
            name: "Olive oil",
            amountCents: 2378,
            quantity: 1,
            split: { kind: "equal", participantIds: [group.myParticipantId, bobId] },
          },
        ],
      },
    });
    expect(res.status()).toBe(201);
    expensePath = `${groupPath}/expenses/${((await res.json()) as { id: string }).id}`;
  });

  await test.step("Bob asks to be left out, with a reason", async () => {
    await bobPage.goto(expensePath);
    await expect(bobPage.getByText("$11.89", { exact: true })).toBeVisible();
    await bobPage.getByRole("button", { name: "Ask to be left out" }).click();
    await bobPage.locator("#thread-text").fill("I didn't use any of it");
    await bobPage.getByRole("button", { name: "Ask to be left out" }).click();
    await expect(bobPage.getByText("Waiting for an answer")).toBeVisible();
    await expect(bobPage.getByText("You asked to be left out").first()).toBeVisible();
  });

  await test.step("Alice sees it on her dashboard and takes Bob off", async () => {
    await page.goto("/dashboard");
    await expect(page.getByRole("heading", { name: "1 request is waiting for you" })).toBeVisible();
    await page.getByRole("link", { name: /Bob asked to be left out of Olive oil Target/ }).click();
    await expect(page).toHaveURL(new RegExp(`${expensePath}$`));
    await expect(page.getByText("I didn't use any of it")).toBeVisible();
    await page.getByRole("button", { name: "Take Bob off" }).click();
    await expect(page.getByText("Taken off the bill by You")).toBeVisible();
    await expect(page.getByText("Edited, version 2")).toBeVisible();
    await expect(page.getByText("$23.78", { exact: true }).first()).toBeVisible();
  });

  await test.step("Bob is off the bill and owes nothing for it", async () => {
    await bobPage.reload();
    await expect(bobPage.getByText("Not included")).toBeVisible();
    await bobPage.goto(groupPath);
    // The balance slip writes its line twice: plain for screen readers, and per character for
    // the rising animation. Either copy proves the balance.
    await expect(
      bobPage.getByRole("region", { name: "Your balance" }).getByText("You're settled up").first(),
    ).toBeVisible();
  });

  await bobContext.close();
});
