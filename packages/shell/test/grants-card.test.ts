// Freigaben eines Users: gespeichert erst mit „Speichern“ der Karte des Benutzers (Ereignis `save`)
import type { UserInfo } from "@voltgate/sdk/schema";
import type { VoltgateCheckbox } from "@voltgate/ui";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { GrantsCard } from "../src/pages/users/grants-card.js";
import type { UserCard } from "../src/pages/users/user-card.js";
import { t } from "../src/store.js";
import { assetInfo, deviceInfo, HOUSE } from "./device-fixtures.js";
import {
  alertText,
  ApiFailure,
  button,
  click,
  coreError,
  type FakeCore,
  fakeCore,
  find,
  findAll,
  mount,
  signIn,
} from "./fake-core.js";

await import("@voltgate/ui");
await import("../src/pages/users/grants-card.js");
await import("../src/pages/users/user-card.js");

const USER = "/api/v1/users/7";
const GRANTS = `${USER}/grants`;
const uli: UserInfo = {
  ...{ id: 7, name: "Uli User", login: "uli", role: "user", passwordChange: false },
  ...{ lastLogin: null, grants: ["boiler"] },
};
const ASSETS = [
  ...[assetInfo("boiler"), assetInfo("heater")],
  assetInfo("locked", { switchable: false }),
  assetInfo("wallbox", { room: "garage" }),
];

let core: FakeCore;
beforeEach(() => {
  core = fakeCore({
    "GET /api/v1/assets": { assets: ASSETS },
    "GET /api/v1/devices": { devices: ASSETS.map((asset) => deviceInfo(asset.device)) },
    "GET /api/v1/house": HOUSE,
    [`PUT ${USER}`]: uli,
    [`PUT ${GRANTS}`]: uli,
  });
  signIn();
});
afterEach(() => core.restore());

/** Karte des Benutzers mit den Freigaben darin, verbunden wie auf der Seite „Benutzer“ */
async function open(): Promise<{ grants: GrantsCard; card: UserCard }> {
  const card = await mount<UserCard>("voltgate-user-card", { user: uli });
  const grants = await mount<GrantsCard>("voltgate-grants-card", { user: uli });
  card.append(grants);
  card.addEventListener("save", (event) =>
    (event as CustomEvent<{ wait: Promise<void>[] }>).detail.wait.push(grants.save()),
  );
  return { grants, card };
}
const save = (card: UserCard) => click(button(card, t("shell.save")));
const box = (grants: GrantsCard, selector: string) =>
  find(grants, `${selector}`, "[role=checkbox]");
const checked = (grants: GrantsCard) =>
  findAll<VoltgateCheckbox>(grants, "voltgate-checkbox[data-asset]")
    .filter((each) => each.checked)
    .map((each) => each.dataset.asset);

describe("voltgate-grants-card", () => {
  it("sendet die ganze Liste erst mit „Speichern“", async () => {
    const { grants, card } = await open();
    expect(checked(grants)).toEqual(["boiler"]);
    await click(box(grants, "[data-asset=wallbox]"));
    await click(box(grants, "[data-asset=boiler]"));
    expect(core.writes()).toEqual([]);
    await save(card);
    expect(core.writes().at(-1)).toEqual({
      ...{ method: "PUT", path: GRANTS, body: { assets: ["wallbox"] } },
    });
  });

  it("„ganzer Raum“ gibt alle Geräte mit Erlaubnis frei, nicht die gesperrten", async () => {
    const { grants, card } = await open();
    await click(box(grants, "[data-room=technik] > voltgate-checkbox"));
    expect(checked(grants)).toEqual(["boiler", "heater"]);
    await save(card);
    expect(core.writes().at(-1)?.body).toEqual({ assets: ["boiler", "heater"] });
    expect(findAll(grants, "voltgate-checkbox[data-asset=locked]")).toEqual([]);
  });

  it("ein Fehler steht in der Karte des Benutzers, der Entwurf bleibt", async () => {
    core.answer(`PUT ${GRANTS}`, new ApiFailure(422, "grant-invalid"));
    const { grants, card } = await open();
    await click(box(grants, "[data-asset=wallbox]"));
    await save(card);
    expect(alertText(card)).toBe(coreError("grant-invalid"));
    expect(findAll(card, "[role=status]")).toEqual([]);
    expect(checked(grants)).toEqual(["boiler", "wallbox"]);
  });

  it("zeigt einen Fehler beim Laden", async () => {
    core.answer("GET /api/v1/assets", new ApiFailure(500, "internal"));
    const grants = await mount<GrantsCard>("voltgate-grants-card", { user: uli });
    expect(alertText(grants)).toBe(coreError("internal"));
  });
});
