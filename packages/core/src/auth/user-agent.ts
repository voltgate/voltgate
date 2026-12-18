// Gerät und Browser einer Sitzung aus dem User-Agent; der rohe User-Agent wird nicht gespeichert.
// iPadOS meldet sich wie ein Mac und ist ohne Touch-Erkennung nicht unterscheidbar → `mac`.
import type { LoginSessionBrowser, LoginSessionDevice } from "@voltgate/sdk/schema";

export function parseUserAgent(ua: string | undefined): {
  device: LoginSessionDevice;
  browser: LoginSessionBrowser;
} {
  const text = ua ?? "";
  return { device: deviceOf(text), browser: browserOf(text) };
}

function deviceOf(ua: string): LoginSessionDevice {
  if (/iPhone|iPod/.test(ua)) return "phone";
  if (/iPad/.test(ua)) return "tablet";
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? "phone" : "tablet";
  if (/Macintosh|Mac OS X/.test(ua)) return "mac";
  if (/Windows/.test(ua)) return "windows";
  if (/Linux|X11/.test(ua)) return "linux";
  return "other";
}

/** Reihenfolge wichtig: Edge und Chrome nennen auch „Safari“, Edge auch „Chrome“ */
function browserOf(ua: string): LoginSessionBrowser {
  if (/Edg(e|A|iOS)?\//.test(ua)) return "edge";
  if (/Firefox\/|FxiOS\//.test(ua)) return "firefox";
  if (/Chrome\/|CriOS\//.test(ua)) return "chrome";
  if (/Safari\//.test(ua)) return "safari";
  return "other";
}
