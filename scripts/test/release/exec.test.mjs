import { describe, expect, it } from "vitest";
import { createExec, ExecError } from "../../lib/release/exec.mjs";

const node = process.execPath;

/** exec, dessen Ausgaben in `lines` landen */
function collecting() {
  const lines = [];
  const exec = createExec();
  exec.pipeTo({ line: (text) => lines.push(text) });
  return { exec, lines };
}

describe("createExec", () => {
  it("run meldet stdout und stderr zeilenweise, auch ohne Zeilenende und mit Umlauten", async () => {
    const { exec, lines } = collecting();
    await exec.run(node, ["-e", 'console.log("eins\\nzwei"); process.stderr.write("drüben")']);
    expect(lines.sort()).toEqual(["drüben", "eins", "zwei"]);
  });

  it("run reicht input durch; ohne input ist stdin leer", async () => {
    const { exec, lines } = collecting();
    const cat = ["-e", "process.stdin.pipe(process.stdout)"];
    await exec.run(node, cat, { input: "a\nb" });
    await exec.run(node, cat);
    expect(lines).toEqual(["a", "b"]);
  });

  it("run und interactive melden Exit-Code und Signal als ExecError, mit label statt Befehl", async () => {
    const { exec } = collecting();
    const failed = await exec
      .run(node, ["-e", "process.exit(3)"], { label: "npm run test" })
      .catch((e) => e);
    expect(failed).toBeInstanceOf(ExecError);
    expect(failed).toMatchObject({ status: 3, message: "npm run test endete mit 3" });
    const exited = await exec.interactive(node, ["-e", "process.exit(2)"]).catch((e) => e);
    expect(exited).toMatchObject({ status: 2 });
    const killed = await exec
      .interactive(node, ["-e", 'process.kill(process.pid, "SIGTERM")'])
      .catch((e) => e);
    expect(killed).toMatchObject({ status: null });
  });

  it("run scheitert auch, wenn das Programm fehlt oder die Eingabe nicht liest", async () => {
    const { exec } = collecting();
    await expect(exec.run("gibt-es-nicht-xyz", [])).rejects.toThrow(ExecError);
    const big = "x".repeat(5_000_000);
    await expect(exec.run(node, ["-e", "process.exit(1)"], { input: big })).rejects.toThrow(
      "endete mit 1",
    );
  });

  it("Ctrl-C bricht den Schritt ab, auch wenn das Werkzeug mit 0 endet, und beendet den Lauf nicht", async () => {
    const { exec } = collecting();
    const before = process.listenerCount("SIGINT");
    const run = exec.run(node, ["-e", "setTimeout(() => {}, 200)"]);
    process.emit("SIGINT");
    await expect(run).rejects.toMatchObject({ status: null });
    expect(process.listenerCount("SIGINT")).toBe(before);
  });
});
