import { expect } from "@playwright/test";

const MAILPIT_URL = (process.env.MAILPIT_URL ?? "http://localhost:8025").replace(/\/$/, "");

interface MailpitSearch {
  messages: Array<{ ID: string; Subject: string }>;
}

interface MailpitMessage {
  Text: string;
}

/**
 * The first link in the newest email to `to` whose subject matches. Polls Mailpit's API until it
 * arrives, so callers never sleep.
 */
export async function linkFromEmail(to: string, subject: RegExp): Promise<string> {
  let id: string | undefined;
  await expect
    .poll(
      async () => {
        const res = await fetch(
          `${MAILPIT_URL}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`,
        );
        if (!res.ok) return undefined;
        const { messages } = (await res.json()) as MailpitSearch;
        id = messages.find((m) => subject.test(m.Subject))?.ID;
        return id;
      },
      { message: `email to ${to} matching ${subject}`, timeout: 20_000 },
    )
    .toBeTruthy();

  const res = await fetch(`${MAILPIT_URL}/api/v1/message/${id}`);
  const { Text } = (await res.json()) as MailpitMessage;
  const link = /https?:\/\/\S+/.exec(Text)?.[0];
  if (!link) throw new Error(`no link in the email to ${to}`);
  return link;
}
