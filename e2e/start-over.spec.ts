// Co-authored-by: Claude Code <noreply@anthropic.com>
// Start over = Forget me (#57): confirm first, then nothing stays on the device.
import { expect, test, type Page } from "@playwright/test";

const dialogName = "Start over and delete your data?";

/** Puts a profile record where lib/profile-store keeps it (DB "civich"). */
async function seedProfile(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open("civich", 1);
        open.onupgradeneeded = () => open.result.createObjectStore("profile");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction("profile", "readwrite");
          tx.objectStore("profile").put({ facts: ["seeded"] }, "current");
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
  );
}

/**
 * The stored profile record, or null. Reading doesn't create the database;
 * the app itself may reopen it empty (e.g. to read the profile on load).
 */
const storedProfile = (page: Page) =>
  page.evaluate(async () => {
    const dbs = await indexedDB.databases();
    if (!dbs.some((db) => db.name === "civich")) return null;
    return new Promise<unknown>((resolve, reject) => {
      const open = indexedDB.open("civich");
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        if (!db.objectStoreNames.contains("profile")) {
          db.close();
          resolve(null);
          return;
        }
        const get = db
          .transaction("profile")
          .objectStore("profile")
          .get("current");
        get.onsuccess = () => {
          db.close();
          resolve(get.result ?? null);
        };
        get.onerror = () => reject(get.error);
      };
    });
  });

async function startConversation(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: /I'm moving/ }).click();
  const chat = page.getByRole("region", { name: "Conversation" });
  await expect(chat).toBeVisible();
  return chat;
}

test("cancel and Esc keep the conversation", async ({ page }) => {
  const chat = await startConversation(page);
  const startOver = page.getByRole("button", { name: "Start over" });

  await startOver.click();
  const dialog = page.getByRole("alertdialog", { name: dialogName });
  await expect(dialog).toContainText("Nothing is stored on our server");
  await dialog.getByRole("button", { name: "Keep my data" }).click();
  await expect(dialog).toBeHidden();
  await expect(startOver).toBeFocused();

  await startOver.press("Enter");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(startOver).toBeFocused();
  await expect(chat).toBeVisible();
});

test("confirming deletes the local profile and returns home", async ({
  page,
}) => {
  await startConversation(page);
  await seedProfile(page);
  expect(await storedProfile(page)).not.toBeNull();

  await page.getByRole("button", { name: "Start over" }).click();
  await page
    .getByRole("alertdialog", { name: dialogName })
    .getByRole("button", { name: "Delete and start over" })
    .click();

  const home = page.getByRole("heading", {
    level: 1,
    name: "What do you need to do?",
  });
  await expect(home).toBeFocused();
  expect(await storedProfile(page)).toBeNull();

  await page.reload();
  await expect(home).toBeVisible();
  expect(await storedProfile(page)).toBeNull();
});

test("another tab holding the data blocks the wipe, with a message", async ({
  page,
  context,
}) => {
  await startConversation(page);
  await seedProfile(page);

  // A second tab keeps the database open and never lets go.
  const other = await context.newPage();
  await other.goto("/");
  await other.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const open = indexedDB.open("civich", 1);
        open.onsuccess = () => {
          (window as unknown as { held: IDBDatabase }).held = open.result;
          resolve();
        };
      }),
  );

  await page.getByRole("button", { name: "Start over" }).click();
  const dialog = page.getByRole("alertdialog", { name: dialogName });
  await dialog.getByRole("button", { name: "Delete and start over" }).click();
  await expect(dialog.getByRole("alert")).toContainText("open in another tab", {
    timeout: 10_000,
  });
  await expect(dialog).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Conversation" }),
  ).toBeVisible();
});
