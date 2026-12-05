// Co-authored-by: Claude Code <noreply@anthropic.com>
// The intake conversation in mock mode (no Apertus). A picked procedure
// needs no model call: the engine's questions are asked in English. Free
// text has no recording, so the chat goes straight to the demo (Giulia).
import { expect, test, type Page } from "@playwright/test";

async function startMoving(page: Page) {
  await page.goto("/");
  const input = page.getByLabel("Describe what you need to do");
  await input.fill("I'm moving from Morges to Lausanne");
  await input.press("Enter");
  const chat = page.getByRole("region", { name: "Conversation" });
  await expect(chat.getByText(/This is the demo/)).toBeVisible();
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
  // "Why I need this" (#55): click opens the pack's why, Esc closes it and
  // gives focus back; Enter on the focused button opens it again.
  const why = chat.getByRole("button", { name: "Why I need this" }).last();
  await expect(why).toHaveAttribute("aria-expanded", "false");
  await why.click();
  const popover = page.getByRole("dialog", { name: "Why I need this" });
  await expect(popover).toContainText(/extra steps with their school/);
  await expect(why).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(popover).toBeHidden();
  await expect(why).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(popover).toBeVisible();
  await page.keyboard.press("Escape");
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
  // Answered questions don't keep their buttons: the only "B permit" left
  // is the fact's chip, which opens its edit popover (#56).
  await expect(chat.getByRole("button", { name: "B permit" })).toHaveCount(1);
  await expect(facts.getByRole("button", { name: "B permit" })).toBeVisible();

  // Nothing is left to ask, so the composer says so instead of taking a
  // message the conversation has no answer for (#134).
  const composer = chat.getByLabel("Your answer");
  await expect(composer).toBeDisabled();
  await expect(composer).toHaveAttribute(
    "placeholder",
    /Use .Start over. to begin again/,
  );
  await expect(chat.getByRole("button", { name: "Send" })).toBeDisabled();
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

/** The accessible name of whatever has focus right now. */
async function focused(page: Page): Promise<string> {
  return page.evaluate(() => {
    const el = document.activeElement;
    if (!el || el === document.body) return "(body)";
    const label =
      el.getAttribute("aria-label") ??
      (el.id
        ? document.querySelector(`label[for="${el.id}"]`)?.textContent
        : null) ??
      el.textContent;
    return (label ?? el.tagName).trim();
  });
}

/**
 * Presses Tab (or Shift+Tab with `back`) until `name` has focus, and reports
 * how many presses it took.
 */
async function tabTo(
  page: Page,
  name: RegExp,
  limit = 6,
  { back = false } = {},
): Promise<number> {
  for (let presses = 1; presses <= limit; presses++) {
    await page.keyboard.press(back ? "Shift+Tab" : "Tab");
    if (name.test(await focused(page))) return presses;
  }
  throw new Error(
    `nothing matching ${name} had focus after ${limit} Tab presses; ` +
      `focus is on "${await focused(page)}"`,
  );
}

// Drives the flow with real Tab presses rather than calling .focus() on the
// next control: a test that focuses what it wants passes whatever the tab
// order is, and hid that focus dropped to <body> after every answer (#126).
test("the conversation works with the keyboard only", async ({ page }) => {
  const chat = await startMoving(page);
  await expect(chat.getByRole("button", { name: "Yes" })).toBeVisible();

  // The restatement takes focus when it appears, so Yes is reachable without
  // tabbing through the thread.
  expect(await focused(page)).toMatch(/Yes/);
  await page.keyboard.press("Enter");

  // Each answer must hand focus to the next question, not to <body>.
  await expect(
    chat.getByText("Will any children move with you?"),
  ).toBeVisible();
  expect(await focused(page)).toMatch(/No/);
  await page.keyboard.press("Space");

  await expect(chat.getByRole("button", { name: "B permit" })).toBeVisible();
  // The permit question's first option, so focus moved into the new widget.
  expect(await focused(page)).toMatch(/None, I'm Swiss/);
  // The ⓘ "Why I need this" sits right after the question text (#55), so it
  // is one Shift+Tab before the first option.
  expect(await tabTo(page, /Why I need this/, 3, { back: true })).toBe(1);

  // Tab order then goes through the options and the fact chips (#56), and
  // reaches the composer, which is the last control.
  await tabTo(page, /Your answer/, 16);
});

test("the nationality question can be answered from the keyboard", async ({
  page,
}) => {
  const chat = await startMoving(page);
  await chat.getByRole("button", { name: "Yes" }).click();
  await chat.getByRole("button", { name: "No", exact: true }).click();
  await chat.getByRole("button", { name: "B permit" }).click();

  // A text question focuses its input, so the answer can be typed straight
  // away and submitted with Enter.
  await expect(chat.getByLabel("What is your nationality?")).toBeFocused();
  await page.keyboard.type("Italian");
  await page.keyboard.press("Enter");

  await expect(chat.getByText(/That's all I need for now/)).toBeVisible();
});

test("Giulia's sentence goes through the recorded intake (#44)", async ({
  page,
}) => {
  // Same text as scripts/record-giulia-intake.ts: fixtures/apertus/ holds
  // the model's answers for it, so mock mode replays the real intake.
  await page.goto("/");
  const input = page.getByLabel("Describe what you need to do");
  await input.fill(
    "I'm moving from Morges to Lausanne on 1 March with my dog, a B permit and a car",
  );
  await input.press("Enter");
  const chat = page.getByRole("region", { name: "Conversation" });

  await expect(chat.getByText(/You are moving from Morges/)).toBeVisible();
  await expect(chat.getByText(/This is the demo/)).toHaveCount(0);
  await chat.getByRole("button", { name: "Yes" }).click();
  const facts = chat.getByRole("region", { name: "What I know about you" });
  await expect(facts.getByRole("listitem")).toHaveText([
    "Morges → Lausanne",
    "1 March 2027",
    /^B( permit)?$/, // "B" until #161 labels proposed choices
    "Car",
    "Dog",
  ]);

  await chat
    .getByRole("group", {
      name: "Does your residence permit expire within the next 3 months?",
    })
    .getByRole("button", { name: "No" })
    .click();

  // A typed answer: replayed record_fact, confirmed with Yes.
  await chat.getByLabel("Your answer").fill("No, no children");
  await chat.getByRole("button", { name: "Send" }).click();
  await expect(chat.getByText(/I understood: .*Is that right\?/)).toBeVisible();
  await chat.getByRole("button", { name: "Yes" }).last().click();

  await expect(chat.getByText(/That's all I need for now/)).toBeVisible();
  await expect(facts.getByRole("listitem").last()).toHaveText("No children");
});

test("a picked procedure asks the engine's questions in English", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: /I'm moving/ }).click();
  const chat = page.getByRole("region", { name: "Conversation" });

  await chat.getByLabel("Which commune are you moving from?").fill("Morges");
  await chat.getByRole("button", { name: "OK" }).click();
  await chat
    .getByLabel("Which commune in Vaud are you moving to?")
    .fill("Lausanne");
  await chat.getByRole("button", { name: "OK" }).click();
  await chat.getByLabel("When do you move in?").fill("2027-03-01");
  await chat.getByRole("button", { name: "OK" }).click();

  // Typed answers need the model, which mock mode doesn't have.
  await chat.getByLabel("Your answer").fill("a C permit");
  await chat.getByRole("button", { name: "Send" }).click();
  await expect(chat.getByText(/can't read typed answers/)).toBeVisible();

  await chat.getByRole("button", { name: "C permit" }).click();
  await chat
    .getByRole("group", {
      name: "Do you have a vehicle registered in your name?",
    })
    .getByRole("button", { name: "Yes" })
    .click();
  await chat
    .getByRole("group", { name: "Do you have a dog?" })
    .getByRole("button", { name: "No" })
    .click();
  await chat
    .getByRole("group", { name: "Are school-age children moving with you?" })
    .getByRole("button", { name: "No" })
    .click();

  await expect(chat.getByText(/That's all I need for now/)).toBeVisible();
  await expect(chat).not.toContainText(/Quel|Avez-vous|Dans quelle/);
  const facts = chat.getByRole("region", { name: "What I know about you" });
  await expect(facts.getByRole("listitem")).toHaveText([
    "Morges → Lausanne",
    "1 March 2027",
    "C permit",
    "Car",
    "No dog",
    "No children",
  ]);
});

test("a procedure without a pack says so", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Become Swiss/ }).click();
  const chat = page.getByRole("region", { name: "Conversation" });
  await expect(chat.getByText(/don't have checked rules/)).toBeVisible();
});
