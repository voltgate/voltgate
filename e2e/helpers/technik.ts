// Bereich „Technik“ im Gerätedetail: startet ausgeblendet, Zustand je Browser
import type { Locator, Page } from "@playwright/test";
import { expect } from "./fixtures.js";

/** „Technik“ einblenden (falls noch aus) und den Bereich zurückgeben */
export async function showTechnik(page: Page): Promise<Locator> {
  const technik = page.getByTestId("technik");
  const toggle = technik.getByRole("button", { name: /^(Einblenden|Ausblenden)$/ });
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  return technik;
}
