// Einstieg des Workers: der Core lädt dist/worker.mjs; `defineAddon` verbindet sich mit ihm
import { defineAddon } from "@voltgate/sdk/worker";
import { timeWindow } from "./window.js";

export default defineAddon({
  strategies: { window: timeWindow },
});
