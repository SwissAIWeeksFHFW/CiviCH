// Co-authored-by: Claude Code <noreply@anthropic.com>
// The plan board on Giulia's fixture plan, shown once the intake is done.
import { expect, test, type Page } from "@playwright/test";

async function finishIntake(page: Page) {
  await page.goto("/");
  // Free text has no recording in mock mode, so this runs the demo.
  const input = page.getByLabel("Describe what you need to do");
  await input.fill("I'm moving from Morges to Lausanne");
  await input.press("Enter");
  const chat = page.getByRole("region", { name: "Conversation" });
  await chat.getByRole("button", { name: "Yes" }).click();
  await chat.getByRole("button", { name: "No", exact: true }).click();
  await chat.getByRole("button", { name: "B permit" }).click();
  await chat.getByLabel("What is your nationality?").fill("Italian");
  await chat.getByRole("button", { name: "OK" }).click();
  return page.getByRole("region", { name: "Your steps" });
}

test("shows Giulia's plan in layout order with moving day", async ({
  page,
}) => {
  const steps = await finishIntake(page);
  await expect(
    steps.getByRole("heading", { name: "Your move to Lausanne" }),
  ).toBeVisible();
  await expect(steps.getByText("0 of 7 done")).toBeVisible();

  const timeline = steps.getByRole("list", { name: "Steps, in order" });
  const rows = timeline.locator(":scope > li");
  await expect(rows).toHaveCount(10);
  await expect(rows.nth(0)).toContainText("Before you move");
  await expect(rows.nth(1)).toContainText("Step 1");
  await expect(rows.nth(1)).toContainText("Next up");
  await expect(rows.nth(4)).toContainText("Moving day");
  await expect(rows.nth(4)).toContainText("Monday, 1 March 2027");
  await expect(rows.nth(5)).toContainText("After you arrive");
  await expect(rows.nth(6)).toContainText("by 15 Mar 2027");
  // renew_permit could not be checked: said in text, never "next up".
  await expect(rows.nth(7)).toContainText(
    "⚠ Unverified · ask Contrôle des habitants de votre nouvelle commune",
  );
  await expect(rows.nth(7)).not.toContainText("Next up");
  await expect(timeline.getByText(/Next up/)).toHaveCount(1);
});

test("lists the steps that are not needed, with the reason", async ({
  page,
}) => {
  const steps = await finishIntake(page);
  const toggle = steps.getByRole("button", { name: /Not needed for you/ });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(steps.getByText(/You answered No/)).toBeHidden();

  await toggle.press("Enter");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(steps.getByText(/You answered No/)).toBeVisible();
});
