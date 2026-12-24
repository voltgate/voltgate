// Karte „Strategien“ im Gerätedetail: Akkordeon, anfangs ist die erste eingeschaltete Zeile offen
import type { Locator } from "@playwright/test";
import { expect } from "./fixtures.js";

/** Zeile aufklappen, falls sie noch zu ist */
export async function openStrategy(row: Locator): Promise<void> {
  const button = row.locator("button.open");
  await expect(button).toBeVisible();
  if ((await button.getAttribute("aria-expanded")) !== "true") await button.click();
  await expect(button).toHaveAttribute("aria-expanded", "true");
}
