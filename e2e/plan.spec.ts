// Co-authored-by: Claude Code <noreply@anthropic.com>
// The plan board on Giulia's fixture plan, shown once the intake is done.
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
  await typeAnswer(chat, "Italian");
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
  // 2 phases, 7 steps, moving day, then the official sources card.
  await expect(rows).toHaveCount(11);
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

test("builds the user's own plan from /api/plan after the intake (#69)", async ({
  page,
}) => {
  // Giulia's exact sentence has a recording, so this runs the real intake.
  await page.goto("/");
  const input = page.getByLabel("Describe what you need to do");
  await input.fill(
    "I'm moving from Morges to Lausanne on 1 March with my dog, a B permit and a car",
  );
  await input.press("Enter");
  const chat = page.getByRole("region", { name: "Conversation" });
  const steps = page.getByRole("region", { name: "Your steps" });
  await chat.getByRole("button", { name: "Yes" }).click();

  // While the intake runs, only the placeholder.
  await expect(steps.getByText(/More steps are on their way/)).toBeVisible();

  await chat
    .getByRole("group", {
      name: "Does your residence permit expire within the next 3 months?",
    })
    .getByRole("button", { name: "No" })
    .click();
  await chat
    .getByRole("group", { name: "Are school-age children moving with you?" })
    .getByRole("button", { name: "No" })
    .click();

  await expect(
    steps.getByRole("status").filter({ hasText: /facts confirmed/ }),
  ).toHaveText(/^8 facts confirmed · 8 steps apply/);
  await expect(
    steps.getByRole("heading", { name: "Your move to Lausanne" }),
  ).toBeVisible();
  // 8, not the fixture's 7: the pack has more steps, and "No" to the permit
  // expiring drops the renewal the fixture leaves undecidable.
  await expect(steps.getByText("0 of 8 done")).toBeVisible();
  // Steps the fixture doesn't have: the board follows the engine.
  await expect(
    steps.getByRole("button", {
      name: "Prévenir les services industriels et votre opérateur",
    }),
  ).toBeVisible();
  await expect(
    steps.getByRole("button", {
      name: "Désinscrire votre chien de votre ancienne commune",
    }),
  ).toBeVisible();
  // Their details come with layout_ready (#141), so they get sources too.
  await expect(
    steps
      .getByRole("region", { name: "Check it on the official pages" })
      .getByText("Désinscrire votre chien de votre ancienne commune"),
  ).toBeVisible();
  await expect(steps.getByText("Before you move")).toBeVisible();
  await expect(steps.getByText(/More steps are on their way/)).toHaveCount(0);

  // Then each commune's own steps, generated from its official pages (#186).
  const leaving = steps.getByRole("region", { name: "Leaving Morges" });
  const arriving = steps.getByRole("region", { name: "Arriving in Lausanne" });
  await expect(
    leaving.getByText(
      "✎ Generated from Morges's official pages · quotes verified",
    ),
  ).toBeVisible();
  await expect(
    arriving.getByText(
      "✎ Generated from Lausanne's official pages · quotes verified",
    ),
  ).toBeVisible();
  const departure = leaving.getByRole("button", {
    name: "Announce your departure from Morges",
  });
  await departure.click();
  await expect(departure).toHaveAttribute("aria-expanded", "true");
  const panel = page.locator(
    `#${await departure.getAttribute("aria-controls")}`,
  );
  await expect(
    panel.getByRole("heading", { name: "On the official page" }),
  ).toBeVisible();
  await expect(panel.getByText("Quote checked against the page")).toBeVisible();
  await expect(panel.locator("blockquote").first()).toContainText(
    "vous devez annoncer sans délai votre départ",
  );
  await departure.press("Escape");
  await expect(departure).toHaveAttribute("aria-expanded", "false");
});

test("a step card opens with its details and closes with Esc", async ({
  page,
}) => {
  const steps = await finishIntake(page);
  const toggle = steps.getByRole("button", {
    name: "Vous inscrire au Contrôle des habitants de Lausanne",
  });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  const panel = page.locator(`#${await toggle.getAttribute("aria-controls")}`);
  await expect(panel).toBeHidden();

  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(panel).toBeVisible();
  await expect(
    panel.getByRole("heading", { name: "What to do" }),
  ).toBeVisible();
  await expect(panel).toContainText(
    "Si votre ancienne commune utilise eDéménagement",
  );
  await expect(
    panel.getByRole("heading", { name: "Have these ready" }),
  ).toBeVisible();
  await expect(panel).toContainText(
    "Une copie couleur de votre pièce d'identité valable",
  );
  await expect(panel).toContainText("so the 14-day limit ends on 15 March");
  await expect(panel).toContainText("Checked against the official rules");
  const source = panel.getByRole("link", {
    name: /Inscription à Lausanne pour une personne de nationalité UE\/AELE/,
  });
  await expect(source).toHaveAttribute(
    "href",
    "https://www.lausanne.ch/prestations/controle-des-habitants/arrivee-inscription-UE-AELE.html",
  );
  await expect(source).toHaveAttribute("target", "_blank");

  // Esc closes it and focus stays on the card's title.
  await source.focus();
  await page.keyboard.press("Escape");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(panel).toBeHidden();
  await expect(toggle).toBeFocused();

  // Enter and Space open and close it from the keyboard.
  await page.keyboard.press("Enter");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Space");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
});

test("an unverified step never claims it was checked", async ({ page }) => {
  const steps = await finishIntake(page);
  const toggle = steps.getByRole("button", {
    name: "Renouveler votre permis au guichet de votre nouvelle commune",
  });
  await toggle.click();
  const panel = page.locator(`#${await toggle.getAttribute("aria-controls")}`);
  await expect(panel).toBeVisible();
  await expect(panel).not.toContainText("Checked against the official rules");
});

test("the official sources card links one page per step", async ({ page }) => {
  const steps = await finishIntake(page);
  const card = steps.getByRole("region", {
    name: "Check it on the official pages",
  });
  await expect(card).toContainText("Official sources");
  const links = card.getByRole("link");
  await expect(links).toHaveCount(7);
  for (const link of await links.all()) {
    await expect(link).toHaveAttribute("href", /^https:\/\//);
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).toHaveAttribute("rel", "noopener noreferrer");
  }
  await expect(
    card.getByRole("link", { name: /^lausanne\.ch · / }).first(),
  ).toBeVisible();
});
