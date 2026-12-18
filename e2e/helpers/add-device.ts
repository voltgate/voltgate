// Dialog „Gerät hinzufügen“ in drei Schritten: Gerät wählen, Verbindung, Einordnen
import type { Locator, Page } from "@playwright/test";
import { expect } from "./fixtures.js";

export function addDialog(page: Page): Locator {
  return page.getByRole("dialog", { name: "Gerät hinzufügen" });
}

/** Schritt 1: Hersteller wählen, bei mehreren Typen den Typ */
export async function pickMaker(page: Page, maker: string, type?: string): Promise<void> {
  const makers = addDialog(page).getByTestId("makers");
  await makers.getByRole("button", { name: maker }).click();
  if (type)
    await makers.getByRole("group", { name: maker }).getByRole("button", { name: type }).click();
  await expect(addDialog(page).getByTestId("connection-form")).toBeVisible();
}

/** Schritt 2: „Weiter“ testet die Verbindung und öffnet Schritt 3 */
export async function continueToPlace(page: Page): Promise<Locator> {
  const dialog = addDialog(page);
  await dialog.getByRole("button", { name: "Weiter" }).click();
  const form = dialog.getByTestId("asset-form");
  await expect(form).toBeVisible();
  return form;
}
