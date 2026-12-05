// Co-authored-by: Claude Code <noreply@anthropic.com>
// The intake conversation in mock mode (no Apertus). A picked procedure
// needs no model call: the engine's questions are asked in English. Free
// text has no recording, so the chat goes straight to the demo (Giulia).
import { expect, test, type Locator, type Page } from "@playwright/test";

/** Every answer is typed in the composer, then confirmed (#194). */
async function typeAnswer(chat: Locator, text: string) {
  await chat.getByLabel("Your answer").fill(text);
  // Send waits until the composer is no longer busy.
  await chat.getByRole("button", { name: "Send" }).click();
  await chat
    .getByRole("group", { name: /^I understood:/ })
    .getByRole("button", { name: "Yes" })
    .click();
}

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

  await typeAnswer(chat, "Italian");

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

  // A typed question focuses the composer, so the answer can be typed
  // straight away and sent with Enter, then confirmed (#194).
  await expect(chat.getByLabel("Your answer")).toBeFocused();
  await page.keyboard.type("Italian");
  await page.keyboard.press("Enter");
  await expect(
    chat.getByRole("group", { name: /^I understood: Italian/ }),
  ).toBeVisible();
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

  await typeAnswer(chat, "Morges");
  await typeAnswer(chat, "Lausanne");
  await typeAnswer(chat, "2027-03-01");

  // Longer typed answers need the model, which mock mode doesn't have.
  await chat.getByLabel("Your answer").fill("a C permit");
  await chat.getByRole("button", { name: "Send" }).click();
  await expect(chat.getByText(/can only read short answers/)).toBeVisible();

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

test("a procedure without a pack gets an AI-drafted plan", async ({ page }) => {
  // No recording exists for this request, so the API is stubbed: the test
  // covers the browser's side of the AI-drafted tier (#78).
  await page.route("**/api/intake", (route) =>
    route.fulfill({
      json: {
        procedure: {
          packId: null,
          confidence: 0.9,
          restatement: "You'd like to become a Swiss citizen. Is that right?",
          task: "Become a Swiss citizen in Vaud",
        },
        proposedFacts: [],
        next: [
          {
            factId: "has_c_permit",
            type: "boolean",
            text: "Do you have a C permit?",
            why: "Only C permit holders can apply.",
          },
        ],
        done: false,
      },
    }),
  );
  let planBody: unknown;
  await page.route("**/api/plan", (route) => {
    planBody = route.request().postDataJSON();
    const draft = {
      task: "Become a Swiss citizen in Vaud",
      reasoning_summary: "First check the conditions, then apply.",
      phases: [{ id: "apply", label: "Apply" }],
      steps: [
        {
          id: "check-conditions",
          title: "Check the conditions",
          summary: "Make sure you meet the federal conditions.",
          phase: "apply",
          after: [],
          office: "Secrétariat d'État aux migrations",
          how: null,
          deadline: null,
          fee: null,
          documents: [],
          evidence: [{ source_id: "sem-faq", quote: "permis C" }],
          sources: ["sem-faq"],
          droppedClaims: 0,
        },
        {
          id: "ceremony",
          title: "Attend the ceremony",
          summary: "Your commune invites you.",
          phase: "apply",
          after: ["check-conditions"],
          office: "your commune",
          how: null,
          deadline: null,
          fee: null,
          documents: [],
          evidence: [],
          sources: [],
          droppedClaims: 1,
        },
        {
          id: "apply",
          title: "Apply online",
          summary: "Fill in the cantonal form.",
          phase: "apply",
          after: ["check-conditions"],
          office: "Service de la population",
          how: "online",
          deadline: null,
          fee: null,
          documents: [],
          // Written from a page found online; its quote didn't match.
          evidence: [],
          sources: ["web-1"],
          droppedClaims: 1,
        },
      ],
      sources: [
        {
          id: "sem-faq",
          title: "FAQ nationalité",
          url: "https://www.sem.admin.ch/fr/faq",
          origin: "known",
          fetched: "2026-12-04",
          sha256: "a".repeat(64),
        },
        {
          id: "web-1",
          title: "Naturalisation",
          url: "https://www.vd.ch/population/naturalisation",
          origin: "web",
          fetched: "2026-12-05T10:00:00.000Z",
          sha256: "c".repeat(64),
        },
      ],
      searchedWeb: true,
    };
    const events = [
      { type: "facts_locked", factsHash: "b".repeat(64), count: 1 },
      { type: "pack_loaded", pack: null, tier: "ai_drafted", sourceCount: 40 },
      { type: "research", stage: "drafting", sources: 1 },
      { type: "draft_ready", draft },
      {
        type: "layout_ready",
        layout: {
          phases: [
            {
              id: "apply",
              label: "Apply",
              stepIds: ["check-conditions", "ceremony", "apply"],
            },
          ],
          nodes: [
            {
              stepId: "check-conditions",
              phase: "apply",
              lane: 0,
              row: 0,
              due: null,
            },
            { stepId: "ceremony", phase: "apply", lane: 1, row: 0, due: null },
            { stepId: "apply", phase: "apply", lane: 2, row: 0, due: null },
          ],
          edges: [
            { from: "check-conditions", to: "ceremony" },
            { from: "check-conditions", to: "apply" },
          ],
          notNeeded: [],
        },
        titles: {},
        details: null,
      },
    ];
    return route.fulfill({
      contentType: "application/x-ndjson",
      body: events.map((e) => JSON.stringify(e)).join("\n") + "\n",
    });
  });

  await page.goto("/");
  await page.getByRole("button", { name: /Become Swiss/ }).click();
  const chat = page.getByRole("region", { name: "Conversation" });
  await expect(chat.getByText(/become a Swiss citizen/)).toBeVisible();
  await chat.getByRole("button", { name: "Yes" }).click();
  await expect(chat.getByText("Do you have a C permit?")).toBeVisible();
  await chat.getByRole("button", { name: "Yes" }).click();
  await expect(chat.getByText(/That's all I need for now/)).toBeVisible();

  const steps = page.getByRole("region", { name: "Your steps" });
  await expect(
    steps.getByRole("heading", { name: "Become a Swiss citizen in Vaud" }),
  ).toBeVisible();
  await expect(
    steps.getByText("✎ AI-drafted · not rule-checked"),
  ).toBeVisible();
  await expect(
    steps.getByText("Confirm with: Secrétariat d'État aux migrations"),
  ).toBeVisible();
  await expect(
    steps.getByText("⚠ Unverified · ask your commune"),
  ).toBeVisible();
  // Every step backed by a page names it, the web page included, and a
  // step whose wording didn't match is not called unverified.
  await expect(
    steps.getByRole("link", { name: /www\.sem\.admin\.ch/ }),
  ).toBeVisible();
  await expect(
    steps.getByRole("link", { name: /www\.vd\.ch/ }).first(),
  ).toBeVisible();
  await expect(
    steps.getByText("Check the source · confirm with Service de la population"),
  ).toBeVisible();
  await expect(steps.getByText(/Unverified · ask Service/)).toHaveCount(0);
  // The browser sends the task, not a pack id, as the procedure.
  expect(planBody).toMatchObject({
    packId: null,
    procedure: "Become a Swiss citizen in Vaud",
    facts: [{ id: "has_c_permit", value: true, confirmed: true }],
  });

  await steps.getByRole("button", { name: "Check the conditions" }).click();
  await expect(steps.getByText(/permis C/)).toBeVisible();
  await expect(steps.getByText(/Quote checked against the page/)).toBeVisible();
});
