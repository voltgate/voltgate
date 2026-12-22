// Fehler rund um Geräte mit stabilem Code; der HTTP-Status folgt aus dem Code
import { HttpError } from "@voltgate/sdk/internal";

export type DeviceErrorCode =
  | "device-not-found"
  | "device-type-unknown"
  | "capability-unknown"
  | "command-unknown"
  | "command-invalid"
  | "command-failed"
  | "command-unconfirmed"
  | "device-disabled"
  | "addon-has-devices"
  | "provides-invalid"
  | "capability-missing"
  | "charger-busy"
  | "device-identity-mismatch";

const STATUS: Record<DeviceErrorCode, number> = {
  "device-not-found": 404,
  "device-type-unknown": 404,
  "capability-unknown": 422,
  "command-unknown": 422,
  "command-invalid": 422,
  "command-failed": 502,
  "command-unconfirmed": 504,
  "device-disabled": 409,
  "addon-has-devices": 409,
  "provides-invalid": 422,
  "capability-missing": 409,
  "charger-busy": 409,
  "device-identity-mismatch": 409,
};

export class DeviceError extends HttpError {
  override name = "DeviceError";

  constructor(code: DeviceErrorCode, message: string, details: Record<string, unknown> = {}) {
    super(STATUS[code], code, message, details);
  }
}

export function deviceNotFound(id: string): DeviceError {
  return new DeviceError("device-not-found", `Device ${id} does not exist`, { id });
}
