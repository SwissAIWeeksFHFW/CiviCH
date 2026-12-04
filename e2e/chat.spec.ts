// Co-authored-by: Claude Code <noreply@anthropic.com>
// The intake conversation on fixture data (Giulia), until #53 wires the API.
import { expect, test, type Page } from "@playwright/test";

async function startMoving(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: /I'm moving/ }).click();
  return page.getByRole("region", { name: "Conversation" });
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

/** Presses Tab until `name` has focus, and reports how many presses it took. */
async function tabTo(page: Page, name: RegExp, limit = 6): Promise<number> {
  for (let presses = 1; presses <= limit; presses++) {
    await page.keyboard.press("Tab");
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
  // "Why I ask" is reachable from the answer buttons in a few presses.
  expect(await tabTo(page, /Why I ask/)).toBeLessThanOrEqual(5);

  // Tab order then reaches the composer, which is the last control.
  await tabTo(page, /Your answer/, 3);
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
