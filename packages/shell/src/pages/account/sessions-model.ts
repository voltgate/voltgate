// Zeilen der Karte „Sitzungen“ ohne DOM: „Dieses Gerät · Mac · Safari“ bzw. „Telefon · Safari“ und
// „aktiv“ bzw. „zuletzt heute, 09:12“
import type { LoginSessionEntry } from "@voltgate/sdk/schema";
import { lastLoginText } from "../users/users-model.js";

type Translate = (key: string, params?: Record<string, string | number>) => string;

const NS = "shell.account.sessions";

/** Gerät und Browser; die eigene Sitzung mit „Dieses Gerät“ vorn, alte Sitzungen ohne Angaben */
export function sessionLabel(session: LoginSessionEntry, t: Translate): string {
  const parts = [
    session.device && t(`${NS}.device.${session.device}`),
    session.browser && t(`${NS}.browser.${session.browser}`),
  ].filter((part): part is string => Boolean(part));
  if (parts.length === 0) parts.push(t(`${NS}.unknown`));
  return session.current ? [t(`${NS}.thisDevice`), ...parts].join(" · ") : parts.join(" · ");
}

/** „aktiv“ für die eigene Sitzung, sonst die letzte Aktivität (ohne Angabe die Anmeldung) */
export function sessionStatus(
  session: LoginSessionEntry,
  clock: { now: number; timezone: string; locale: string },
  t: Translate,
): string {
  if (session.current) return t(`${NS}.active`);
  const seen = session.lastSeen ?? session.created;
  return t(`${NS}.last`, { when: lastLoginText(seen, clock.now, clock.timezone, t, clock.locale) });
}
