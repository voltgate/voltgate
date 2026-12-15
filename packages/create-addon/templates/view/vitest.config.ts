// Tests unter test/; Views brauchen ein DOM (happy-dom)
import { defineAddonTestConfig } from "@voltgate/sdk/vitest";

export default defineAddonTestConfig({ test: { environment: "happy-dom" } });
