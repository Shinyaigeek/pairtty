import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
const node = Bun.which("node");
const dir = mkdtempSync(join(tmpdir(), "pairtty-launcher-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const NO_EXECVE = join(dir, "no-execve.cjs");
writeFileSync(NO_EXECVE, "process.execve = undefined;\n");

let n = 0;
function install(binary: string | null, mode = 0o755) {
  const prefix = join(dir, `install-${n++}`);
  const launcher = join(prefix, "node_modules/pairtty/bin/pairtty.js");
  mkdirSync(join(prefix, "node_modules/pairtty/bin"), { recursive: true });
  copyFileSync(join(ROOT, "packages/npm/launcher.js"), launcher);
  if (binary === null) return { launcher, bin: "" };
  const name = `pairtty-${process.platform}-${process.arch}`;
  const bin = join(prefix, "node_modules", name, "bin/pairtty");
  mkdirSync(join(prefix, "node_modules", name, "bin"), { recursive: true });
  writeFileSync(join(prefix, "node_modules", name, "package.json"), JSON.stringify({ name }));
  writeFileSync(bin, binary);
  chmodSync(bin, mode);
  return { launcher, bin };
}

const ECHO = `#!/bin/sh\nfor a in "$@"; do echo "arg: $a"; done\necho "home: $PAIRTTY_HOME"\nexit 3\n`;
const run = (launcher: string, preload: string[] = []) =>
  Bun.spawnSync([node!, ...preload, launcher, "show", "two words"], { env: { ...process.env, PAIRTTY_HOME: "/tmp/h" }, stdout: "pipe", stderr: "pipe" });

describe.skipIf(!node)("the npm launcher", () => {
  for (const [how, preload] of [
    ["by exec", []],
    ["through a child process when node has no process.execve", ["-r", NO_EXECVE]],
  ] as const)
    test(`runs this platform's binary ${how}, with the arguments, the environment and the exit code`, () => {
      const r = run(install(ECHO).launcher, [...preload]);
      expect(r.stderr.toString()).toBe("");
      expect(r.stdout.toString()).toBe("arg: show\narg: two words\nhome: /tmp/h\n");
      expect(r.exitCode).toBe(3);
    });

  test("names the platform package npm did not install", () => {
    const r = run(install(null).launcher);
    expect(r.exitCode).toBe(1);
    expect(r.stderr.toString()).toContain(`pairtty: the package pairtty-${process.platform}-${process.arch} is not installed next to pairtty.`);
  });

  test("says which binary it cannot run when the child process fails to start", () => {
    const { launcher, bin } = install(ECHO, 0o644);
    const r = run(launcher, ["-r", NO_EXECVE]);
    expect(r.exitCode).toBe(1);
    expect(r.stderr.toString()).toStartWith(`pairtty: cannot run ${bin}: `);
  });

  test("passes a SIGTERM it receives on to the child process", async () => {
    const { launcher } = install(`#!/bin/sh\ntrap 'echo got TERM; exit 5' TERM\necho ready\nwhile :; do sleep 0.05; done\n`);
    const p = Bun.spawn([node!, "-r", NO_EXECVE, launcher], { stdout: "pipe", stderr: "pipe" });
    const reader = p.stdout.getReader();
    const decoder = new TextDecoder();
    let out = "";
    let sent = false;
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      out += decoder.decode(chunk.value);
      if (!sent && out.includes("ready\n")) {
        p.kill("SIGTERM");
        sent = true;
      }
    }
    expect(out).toBe("ready\ngot TERM\n");
    expect(await p.exited).toBe(5);
  });
});
