import { afterAll, expect, test } from "bun:test";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TARGETS, platformManifest } from "../scripts/npm-pack.ts";

const ROOT = join(import.meta.dir, "..");
const dir = mkdtempSync(join(tmpdir(), "pairtty-musl-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function installWithLdd(ldd: string) {
  const fake = join(dir, `ldd-${Bun.hash(ldd)}`);
  mkdirSync(fake, { recursive: true });
  writeFileSync(join(fake, "uname"), `#!/bin/sh\ncase "$1" in -s) echo Linux ;; -m) echo x86_64 ;; esac\n`);
  writeFileSync(join(fake, "ldd"), `#!/bin/sh\n${ldd}\n`);
  for (const f of ["uname", "ldd"]) chmodSync(join(fake, f), 0o755);
  const r = Bun.spawnSync(["sh", join(ROOT, "install.sh")], {
    env: { ...process.env, PATH: `${fake}:${process.env.PATH}`, PAIRTTY_BASE_URL: `file://${dir}/no-such-release`, PAIRTTY_INSTALL_DIR: join(dir, "bin") },
  });
  return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
}

test("install.sh refuses a musl system before it downloads anything", () => {
  const r = installWithLdd(`echo "musl libc (x86_64)" >&2; echo "Version 1.2.5" >&2; exit 1`);
  expect(r.code).toBe(1);
  expect(r.err).toContain("no build for musl");
  expect(r.out).not.toContain("downloading");
});

test("install.sh goes on to the download on a glibc system", () => {
  expect(installWithLdd(`echo "ldd (GNU libc) 2.31"`).out).toContain("downloading");
});

test("the Linux platform packages tell npm they need glibc, and the macOS ones name no libc", () => {
  for (const t of TARGETS) expect((platformManifest(t, "1.2.3") as { libc?: string[] }).libc).toEqual(t.os === "linux" ? ["glibc"] : undefined);
});

const node = Bun.which("node");
test.skipIf(!node || process.platform !== "linux")("the launcher on a musl system says there is no build, not that a package is missing", () => {
  const musl = join(dir, "musl.cjs");
  writeFileSync(musl, "process.report.getReport = () => ({ header: {} });\n");
  // Outside the repository, whose package.json would make node read the launcher as an ES module.
  const launcher = join(dir, "pairtty.js");
  copyFileSync(join(ROOT, "packages/npm/launcher.js"), launcher);
  const r = Bun.spawnSync([node!, "-r", musl, launcher, "--version"], { stdout: "pipe", stderr: "pipe" });
  expect(r.exitCode).toBe(1);
  expect(r.stderr.toString()).toContain("no build for musl");
  expect(r.stderr.toString()).not.toContain("is not installed");
});
