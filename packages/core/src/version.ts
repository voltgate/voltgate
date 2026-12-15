// Version des Cores aus package.json (esbuild bzw. Vitest setzen __VOLTGATE_VERSION__)
import { PLATFORM_API_VERSION } from "@voltgate/sdk/internal";

export const VERSION: string =
  typeof __VOLTGATE_VERSION__ === "string" ? __VOLTGATE_VERSION__ : "dev";

export const API_VERSION = PLATFORM_API_VERSION;
