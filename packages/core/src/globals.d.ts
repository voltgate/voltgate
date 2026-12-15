// Build-Konstanten (esbuild/Vitest `define`) und Textimporte von SQL-Migrationen
declare const __VOLTGATE_VERSION__: string;

declare module "*.sql?raw" {
  const sql: string;
  export default sql;
}

declare module "*.json?raw" {
  const text: string;
  export default text;
}
