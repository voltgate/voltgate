// Wörter für „Erkannt: schalten und messen“: Core-Capabilities in fester Reihenfolge mit dem
// Schlüssel ihres Worts in der Shell; fremde Capabilities haben kein Wort und entfallen
export const CAPABILITY_WORDS: Readonly<Record<string, string>> = {
  "switch@1": "shell.devices.ability.switch",
  "meter.power@1": "shell.devices.ability.meter",
  "charger@1": "shell.devices.ability.charger",
  "charger.phases@1": "shell.devices.ability.phases",
  "battery@1": "shell.devices.ability.battery",
  "battery.control@1": "shell.devices.ability.batteryControl",
  "tariff.prices@1": "shell.devices.ability.tariff",
  "forecast.pv@1": "shell.devices.ability.forecast",
  "weather@1": "shell.devices.ability.weather",
};

/** Schlüssel der Wörter in der Reihenfolge von `CAPABILITY_WORDS` */
export function detectedWords(provides: readonly string[]): string[] {
  return Object.entries(CAPABILITY_WORDS)
    .filter(([capability]) => provides.includes(capability))
    .map(([, key]) => key);
}
