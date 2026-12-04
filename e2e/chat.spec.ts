// Co-authored-by: Claude Code <noreply@anthropic.com>
// The intake conversation. E2E runs in mock mode, where /api/intake has no
// recording for these inputs and answers 503: the chat says so and offers
// the demo, which runs on fixture data (Giulia).
import { expect, test, type Page } from "@playwright/test";

async function startMoving(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: /I'm moving/ }).click();
  const chat = page.getByRole("region", { name: "Conversation" });
  await expect(chat.getByText(/can't reach Apertus/)).toBeVisible();
  await chat.getByRole("button", { name: "Try the demo" }).click();
  return chat;
}

test("restatement, questions and the facts card", async ({ page }) => {
  const chat = await startMoving(page);
  await expect(chat.getByText(/Did I get that right\?/)).toBeVisible();
  // Nothing is a fact before the user confirms it.
  await expect(chat.getByText("What I know about you")).toHaveCount(0);

  await chat.getByRole("button", { name: "Yes" }).click();
  const facts = chat.getByRole("region", { name: "What I know about you" });
  await expect(facts.getByRole("listitem")).toHaveText([
    "Morges → Lausanne",
    "1 March 2027",
    "Car",
    "Dog",
  ]);

  await expect(
    chat.getByText("Will any children move with you?"),
  ).toBeVisible();
  await chat.getByText("Why I ask").click();
  await expect(chat.getByText(/extra steps with their school/)).toBeVisible();
  await chat.getByRole("button", { name: "No", exact: true }).click();

  await chat.getByRole("button", { name: "B permit" }).click();

  await chat.getByLabel("What is your nationality?").fill("Italian");
  await chat.getByRole("button", { name: "OK" }).click();

  await expect(chat.getByText(/That's all I need for now/)).toBeVisible();
  await expect(facts.getByRole("listitem")).toHaveText([
    "Morges → Lausanne",
    "1 March 2027",
    "Car",
    "Dog",
    "No children",
    "B permit",
    "Italian",
  ]);
  // Answered questions don't keep their buttons.
  await expect(chat.getByRole("button", { name: "B permit" })).toHaveCount(0);
});

test("Not quite asks for a correction, then restates", async ({ page }) => {
  const chat = await startMoving(page);
  await chat.getByRole("button", { name: "Not quite" }).click();
  await expect(chat.getByText(/What should I change\?/)).toBeVisible();
  await expect(chat.getByRole("button", { name: "Yes" })).toHaveCount(0);

  await chat.getByLabel("Your answer").fill("It's on 2 March");
  await chat.getByRole("button", { name: "Send" }).click();
  await expect(chat.getByRole("button", { name: "Yes" })).toBeVisible();
});

test("the conversation works with the keyboard only", async ({ page }) => {
  const chat = await startMoving(page);
  const yes = chat.getByRole("button", { name: "Yes" });
  await yes.focus();
  await page.keyboard.press("Enter");
  const no = chat.getByRole("button", { name: "No", exact: true });
  await expect(no).toBeVisible();
  await no.focus();
  await page.keyboard.press("Space");
  await expect(chat.getByRole("button", { name: "B permit" })).toBeVisible();
});

test("when Apertus can't be reached, Try again asks once more", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: /I'm moving/ }).click();
  const chat = page.getByRole("region", { name: "Conversation" });
  await chat.getByRole("button", { name: "Try again" }).click();
  await expect(chat.getByText(/can't reach Apertus/)).toHaveCount(2);
  await expect(chat.getByRole("button", { name: "Try the demo" })).toHaveCount(
    1,
  );
});
