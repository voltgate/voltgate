// Vite: Shell aus dem Quelltext der Workspace-Pakete. Im Build bleiben `lit`, `@voltgate/ui` und
// `@voltgate/sdk/view` extern (Import Map des Cores), damit Shell und Views dieselben Module nutzen.
// Im Dev-Modus Proxy auf den Core (Port 7090) und dessen Import Map für die Module der Addons.
import { defaultClientConditions, defineConfig, type Plugin } from "vite";

const core = process.env.VOLTGATE_CORE_URL ?? "http://127.0.0.1:7090";

const SHARED = [/^lit$/, /^lit\//, /^@voltgate\/ui$/, /^@voltgate\/sdk\/view$/];

/** Übernimmt die Import Map aus der vom Core ausgelieferten Shell (nur Dev-Server) */
function coreImportMap(): Plugin {
  return {
    name: "voltgate-core-import-map",
    apply: "serve",
    async transformIndexHtml() {
      const html = await fetch(`${core}/`).then(
        (response) => (response.ok ? response.text() : ""),
        () => "",
      );
      const map = /<script type="importmap">([\s\S]*?)<\/script>/.exec(html)?.[1];
      if (!map) return [];
      return [
        { tag: "script", attrs: { type: "importmap" }, children: map, injectTo: "head-prepend" },
      ];
    },
  };
}

export default defineConfig({
  root: import.meta.dirname,
  resolve: { conditions: ["source", ...defaultClientConditions] },
  plugins: [coreImportMap()],
  build: {
    outDir: "dist",
    emptyOutDir: true,
    target: "es2023",
    sourcemap: true,
    rolldownOptions: { external: SHARED },
  },
  server: {
    port: 5173,
    proxy: {
      "/api": { target: core, ws: true, changeOrigin: false },
      "/addons": { target: core, changeOrigin: false },
      "/vendor": { target: core, changeOrigin: false },
    },
  },
});
