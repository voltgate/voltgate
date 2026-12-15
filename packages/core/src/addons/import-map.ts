// Import Map der Shell: geteilte Module (Vertrag `lit@3`, `@voltgate/ui`, `@voltgate/sdk/view`) und Addon-Präfixe
export interface ImportMap {
  imports: Record<string, string>;
}

/** Major-Version von Lit, gegen die Views gebaut werden (Teil der Plattform-API) */
export const LIT_CONTRACT = "3";

/** Geteilte Module liegen versioniert unter `/vendor/<core-version>/` (unveränderlich) */
export function vendorBase(coreVersion: string): string {
  return `/vendor/${coreVersion}/`;
}

export function addonBase(id: string, version: string): string {
  return `/addons/${id}/${version}/`;
}

/** Eine Import Map für Shell und alle Views; `addon:<id>/` zeigt auf die installierte Version */
export function importMap(
  addons: readonly { id: string; version: string }[],
  coreVersion: string,
): ImportMap {
  const base = vendorBase(coreVersion);
  const imports: Record<string, string> = {
    lit: `${base}lit/index.js`,
    "lit/": `${base}lit/`,
    "@voltgate/ui": `${base}voltgate-ui.js`,
    "@voltgate/sdk/view": `${base}voltgate-sdk-view.js`,
  };
  for (const addon of addons) imports[`addon:${addon.id}/`] = addonBase(addon.id, addon.version);
  return { imports };
}

/** Setzt die Import Map an den Anfang von `<head>`, vor jedes Modul-Skript */
export function injectImportMap(html: string, map: ImportMap): string {
  const json = JSON.stringify(map).replace(/</g, "\\u003c");
  const tag = `<script type="importmap">${json}</script>`;
  return html.includes("<head>") ? html.replace("<head>", `<head>\n    ${tag}`) : `${tag}\n${html}`;
}

/** Inhalt von `api/import-map.json`: Struktur der Map und Lit-Vertrag */
export function importMapContract() {
  return {
    info: { title: "voltgate import map", lit: LIT_CONTRACT },
    ...importMap([{ id: "<addon-id>", version: "<version>" }], "<core-version>"),
  };
}
