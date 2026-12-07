// Co-authored-by: Claude Code <noreply@anthropic.com>
// "What I know about you" backed by the profile store (#56): chips can be
// changed or removed, and the facts survive a reload. Picking "I'm moving"
// needs no model call in mock mode: the engine asks its questions.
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

async function pickMoving(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: /I'm moving/ }).click();
  return page.getByRole("region", { name: "Conversation" });
}

async function answerRouteAndDate(page: Page) {
  const chat = await pickMoving(page);
  await typeAnswer(chat, "Morges");
  await typeAnswer(chat, "Lausanne");
  await typeAnswer(chat, "2027-03-01");
  const facts = chat.getByRole("region", { name: "What I know about you" });
  await expect(facts.getByRole("listitem")).toHaveText([
    "Morges → Lausanne",
    "1 March 2027",
  ]);
  // The next question takes focus when it appears; wait for it, so it
  // doesn't move focus away from a chip mid-test.
  await expect(chat.getByRole("button", { name: /C permit/ })).toBeVisible();
  return { chat, facts };
}

test("a chip changes its fact, by keyboard, and the change is kept", async ({
  page,
}) => {
  const { facts } = await answerRouteAndDate(page);
  const date = facts.getByRole("button", { name: "1 March 2027" });
  await expect(date).toHaveAccessibleDescription("change or remove");

  // Esc closes the popover and gives focus back to the chip.
  await date.focus();
  await page.keyboard.press("Enter");
  const popover = page.getByRole("dialog", { name: "Change “1 March 2027”" });
  await expect(popover).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(popover).toBeHidden();
  await expect(date).toBeFocused();

  // Change the date with the same widget the question used.
  await page.keyboard.press("Space");
  await popover.getByLabel("When do you move in?").fill("2027-04-01");
  await popover.getByRole("button", { name: "OK" }).click();
  await expect(popover).toBeHidden();
  await expect(facts.getByRole("listitem")).toHaveText([
    "Morges → Lausanne",
    "1 April 2027",
  ]);

  // The store keeps it: a new conversation starts from the stored facts and
  // does not ask for them again.
  await page.reload();
  const chat = await pickMoving(page);
  const again = chat.getByRole("region", { name: "What I know about you" });
  await expect(again.getByRole("listitem")).toHaveText([
    "Morges → Lausanne",
    "1 April 2027",
  ]);
  await expect(chat.getByLabel(/permit|nationality|vehicle/i)).toBeVisible();
  await expect(chat.getByLabel("When do you move in?")).toHaveCount(0);
});

test("removing a chip forgets its facts and asks for them again", async ({
  page,
}) => {
  const { chat, facts } = await answerRouteAndDate(page);

  await facts.getByRole("button", { name: "Morges → Lausanne" }).click();
  const popover = page.getByRole("dialog", {
    name: "Change “Morges → Lausanne”",
  });
  // The route chip holds two facts: both can be changed here.
  await expect(
    popover.getByLabel("Which commune are you moving from?"),
  ).toBeVisible();
  await popover.getByRole("button", { name: "Remove" }).click();

  await expect(facts.getByRole("listitem")).toHaveText(["1 March 2027"]);
  await expect(
    facts.getByRole("heading", { name: "What I know about you" }),
  ).toBeFocused();

  // The next answer sends the remaining facts; the engine asks for the
  // route again.
  await chat.getByRole("button", { name: /C permit/ }).click();
  await expect(
    chat.getByText("Which commune are you moving from?").last(),
  ).toBeVisible();

  await page.reload();
  const fresh = await pickMoving(page);
  await expect(
    fresh
      .getByRole("region", { name: "What I know about you" })
      .getByRole("listitem"),
  ).toHaveText(["1 March 2027", "C permit"]);
});

/**
 * Makes indexedDB.open answer `ms` later, so the app's first read of the
 * profile is still pending when the user picks a procedure.
 */
async function slowIndexedDb(page: Page, ms: number) {
  await page.addInitScript((delay) => {
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (
      this: IDBFactory,
      ...args: Parameters<IDBFactory["open"]>
    ) {
      const proxy: Record<string, unknown> = {
        result: undefined,
        error: null,
        onsuccess: null,
        onerror: null,
        onupgradeneeded: null,
        onblocked: null,
      };
      setTimeout(() => {
        const request = open.apply(this, args);
        for (const type of ["success", "error", "upgradeneeded", "blocked"]) {
          request.addEventListener(type, (event) => {
            try {
              proxy.result = request.result;
            } catch {
              // No result yet (error or blocked).
            }
            proxy.error = request.error;
            const handler = proxy[`on${type}`];
            if (typeof handler === "function") handler.call(proxy, event);
          });
        }
      }, delay);
      return proxy as unknown as IDBOpenDBRequest;
    };
  }, ms);
}

test("a conversation started before the stored facts load keeps them", async ({
  page,
}) => {
  await answerRouteAndDate(page);

  // Reload with a slow store and pick the procedure straight away (#166).
  await slowIndexedDb(page, 1500);
  await page.reload();
  const chat = await pickMoving(page);
  const facts = chat.getByRole("region", { name: "What I know about you" });

  // The conversation waits for the stored facts: nothing is asked again.
  await expect(facts.getByRole("listitem")).toHaveText([
    "Morges → Lausanne",
    "1 March 2027",
  ]);
  await chat.getByRole("button", { name: /C permit/ }).click();
  await expect(
    chat.getByLabel("Which commune are you moving from?"),
  ).toHaveCount(0);

  // The first answer adds to the store and deletes nothing.
  await expect(facts.getByRole("listitem")).toHaveText([
    "Morges → Lausanne",
    "1 March 2027",
    "C permit",
  ]);
});
