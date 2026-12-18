// API-Aufrufe im Container (mit /opt/voltgate/node/bin/node); Ausgabe als Zeilen <präfix>.<feld>=<wert>
// Aufruf: node api.mjs setup|platform|update|addons [version] [--port 80]
const [command, version] = process.argv.slice(2);
const port = process.env.PORT ?? "80";
const base = `http://127.0.0.1:${port}`;
const headers = { origin: base, "content-type": "application/json" };
const out = (line) => process.stdout.write(`${line}\n`);

async function login() {
  const body = JSON.stringify({ name: "Admin", login: "admin", password: "geheim123" });
  let res = await fetch(`${base}/api/v1/auth/setup`, { method: "POST", headers, body });
  if (res.status !== 200) {
    const credentials = JSON.stringify({ login: "admin", password: "geheim123" });
    res = await fetch(`${base}/api/v1/auth/login`, { method: "POST", headers, body: credentials });
  }
  if (res.status !== 200)
    throw new Error(`Anmeldung fehlgeschlagen: ${res.status} ${await res.text()}`);
  return /voltgate_session=([^;]+)/.exec(res.headers.get("set-cookie"))[1];
}

async function main() {
  const cookie = `voltgate_session=${await login()}`;
  if (command === "platform") {
    const res = await fetch(`${base}/api/v1/platform?refresh=1`, {
      headers: { ...headers, cookie },
    });
    out(`platform=${JSON.stringify(await res.json())}`);
  } else if (command === "update") {
    const res = await fetch(`${base}/api/v1/platform/update`, {
      method: "POST",
      headers: { ...headers, cookie },
      body: JSON.stringify({ version }),
    });
    const body = await res.json();
    out(`post=${res.status}`);
    out(`id=${body.id ?? JSON.stringify(body)}`);
  } else if (command === "addons") {
    const res = await fetch(`${base}/api/v1/addons`, { headers: { ...headers, cookie } });
    const { addons } = await res.json();
    const brief = addons.map(({ id, source, enabled }) => ({ id, source, enabled }));
    out(`addons=${JSON.stringify(brief)}`);
  }
}

main().catch((err) => {
  process.stderr.write(`${err.stack ?? err}\n`);
  process.exit(1);
});
