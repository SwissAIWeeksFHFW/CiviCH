// Co-authored-by: Claude Code <noreply@anthropic.com>
import { expect, test } from "@playwright/test";

test.describe("home screen", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
  });

  test("shows the question and the three procedures", async ({ page }) => {
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "What do you need to do?",
    );
    const choices = page.getByRole("list", { name: "Procedures" });
    for (const name of ["I'm moving", "I'm getting married", "Become Swiss"]) {
      await expect(
        choices.getByRole("button", { name: new RegExp(name) }),
      ).toBeVisible();
    }
  });

  test("picking a procedure opens the conversation", async ({ page }) => {
    await page.getByRole("button", { name: /I'm moving/ }).click();
    const chat = page.getByRole("region", { name: "Conversation" });
    await expect(chat.getByText("I'm moving")).toBeVisible();
    await expect(
      page.getByRole("region", { name: "Your steps" }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(0);
  });

  test("free text starts the conversation, start over resets", async ({
    page,
  }) => {
    const send = page.getByRole("button", { name: "Send" });
    await expect(send).toBeDisabled();
    const input = page.getByLabel("Describe what you need to do");
    await input.fill("I'm moving from Morges to Lausanne");
    await input.press("Enter");
    const chat = page.getByRole("region", { name: "Conversation" });
    await expect(
      chat.getByText("I'm moving from Morges to Lausanne"),
    ).toBeVisible();

    await expect(chat.getByText(/This is the demo/)).toBeVisible();
    await chat.getByLabel("Your answer").fill("With my dog");
    await chat.getByRole("button", { name: "Send" }).click();
    await expect(chat.getByText("With my dog")).toBeVisible();

    await page.getByRole("button", { name: "Start over" }).click();
    await page.getByRole("button", { name: "Delete and start over" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "What do you need to do?",
    );
  });

  test("a procedure can be chosen with the keyboard only", async ({ page }) => {
    const moving = page.getByRole("button", { name: /I'm moving/ });
    for (let i = 0; i < 10; i++) {
      await page.keyboard.press("Tab");
      if (await moving.evaluate((el) => el === document.activeElement)) break;
    }
    await expect(moving).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("region", { name: "Conversation" }),
    ).toBeVisible();
  });
});
