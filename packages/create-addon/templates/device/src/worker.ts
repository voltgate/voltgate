// Einstieg des Workers: der Core lädt dist/worker.mjs; `defineAddon` verbindet sich mit ihm
import { defineAddon } from "@voltgate/sdk/worker";
import { plugSwitch } from "./device.js";

export default defineAddon({
  devices: { "__ID__-switch": plugSwitch },
});
