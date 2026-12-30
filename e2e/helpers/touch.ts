// Berührungen über das DevTools-Protokoll: Playwright kennt nur Tippen. Der Browser erkennt daraus
// wie bei einem echten Finger Scrollen, Zeiger- und Touch-Ereignisse.
import type { Page } from "@playwright/test";

export interface TouchPoint {
  x: number;
  y: number;
}

export interface SwipeOptions {
  /** So lange (ms) halten, bevor sich der Finger bewegt */
  hold?: number;
}

const STEPS = 10;

/** Finger bei `from` aufsetzen, optional halten, nach `to` ziehen und loslassen */
export async function swipe(
  page: Page,
  from: TouchPoint,
  to: TouchPoint,
  { hold = 0 }: SwipeOptions = {},
): Promise<void> {
  const client = await page.context().newCDPSession(page);
  const send = (type: "touchStart" | "touchMove" | "touchEnd", touchPoints: TouchPoint[]) =>
    client.send("Input.dispatchTouchEvent", { type, touchPoints });
  await send("touchStart", [from]);
  if (hold > 0) await page.waitForTimeout(hold);
  for (let step = 1; step <= STEPS; step++) {
    const at = (a: number, b: number) => a + ((b - a) * step) / STEPS;
    await send("touchMove", [{ x: at(from.x, to.x), y: at(from.y, to.y) }]);
  }
  await send("touchEnd", []);
  await client.detach();
}
