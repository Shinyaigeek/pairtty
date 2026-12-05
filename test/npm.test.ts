import { afterAll, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { assetName } from "../packages/cli/src/update/update.model.ts";
import { TARGETS, pack, platformManifest, platformPackageName, wrapperManifest, writePackages } from "../scripts/npm-pack.ts";

const ROOT = join(import.meta.dir, "..");
const dir = mkdtempSync(join(tmpdir(), "pairtty-npm-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

test("each platform package is named like the release asset pairtty update downloads, and npm limits it to that OS and CPU", () => {
  for (const t of TARGETS) {
    const m = platformManifest(t, "1.2.3");
    expect(m.name).toBe(assetName(t.os, t.arch)!);
    expect(m.os).toEqual([t.os]);
    expect(m.cpu).toEqual([t.arch]);
    expect(m).not.toHaveProperty("bin");
  }
});

test("the wrapper depends on every platform package at its own exact version and has no install script", () => {
  const m = wrapperManifest("1.2.3");
  expect(m.name).toBe("pairtty");
  expect(Object.keys(m.optionalDependencies).sort()).toEqual(TARGETS.map(platformPackageName).sort());
  expect(new Set(Object.values(m.optionalDependencies))).toEqual(new Set(["1.2.3"]));
  expect(m).not.toHaveProperty("scripts");
  expect(m.bin).toEqual({ pairtty: "bin/pairtty.js" });
});

test("writePackages packs only the platforms whose binary is present, and the wrapper always", () => {
  const assets = join(dir, "two");
  mkdirSync(assets, { recursive: true });
  writeFileSync(join(assets, "pairtty-linux-x64"), "#!/bin/sh\n");
  writeFileSync(join(assets, "pairtty-darwin-arm64"), "#!/bin/sh\n");
  const dirs = writePackages(assets, join(dir, "two-out"), "0.0.1").map((d) => basename(d));
  expect(dirs).toEqual(["pairtty-linux-x64", "pairtty-darwin-arm64", "pairtty"]);
  expect(readFileSync(join(dir, "two-out", "pairtty", "bin", "pairtty.js"), "utf8")).toStartWith("#!/usr/bin/env node");
});

test("the wrapper and every platform package carry pairtty's LICENSE and the third-party notices", () => {
  const assets = join(dir, "notices");
  mkdirSync(assets, { recursive: true });
  for (const t of TARGETS) writeFileSync(join(assets, platformPackageName(t)), "#!/bin/sh\n");
  const dirs = writePackages(assets, join(dir, "notices-out"), "0.0.4");
  expect(dirs).toHaveLength(TARGETS.length + 1);
  for (const d of dirs)
    for (const f of ["LICENSE", "THIRD_PARTY_LICENSES.md"]) expect(readFileSync(join(d, f), "utf8")).toBe(readFileSync(join(ROOT, f), "utf8"));
});

const here = assetName(process.platform, process.arch);

test.skipIf(!here || !Bun.which("npm"))(
  "npm install -g of the packed wrapper and this platform's package gives a pairtty that runs the binary with the arguments and exit code",
  () => {
    const assets = join(dir, "assets");
    mkdirSync(assets, { recursive: true });
    writeFileSync(join(assets, here!), `#!/bin/sh\necho "args: $@"\necho "home: $PAIRTTY_HOME"\nexit 3\n`);
    chmodSync(join(assets, here!), 0o755);
    const out = join(dir, "out");
    const tarballs = pack(writePackages(assets, out, "0.0.2"), out);
    expect(tarballs.map((t) => basename(t))).toEqual([`${here}-0.0.2.tgz`, "pairtty-0.0.2.tgz"]);
    for (const t of tarballs) {
      const listing = Bun.spawnSync(["tar", "-tzf", t]).stdout.toString();
      for (const f of ["LICENSE", "THIRD_PARTY_LICENSES.md"]) expect(listing).toContain(`package/${f}\n`);
    }

    const prefix = join(dir, "prefix");
    const install = Bun.spawnSync(["npm", "install", "-g", "--prefix", prefix, "--no-audit", "--no-fund", "--loglevel=error", ...tarballs], { stderr: "pipe" });
    expect(install.stderr.toString()).toBe("");
    expect(install.exitCode).toBe(0);

    const run = Bun.spawnSync([join(prefix, "bin", "pairtty"), "show", "--title", "T"], {
      env: { ...process.env, PAIRTTY_HOME: "/tmp/h" },
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(run.stdout.toString()).toBe("args: show --title T\nhome: /tmp/h\n");
    expect(run.exitCode).toBe(3);
  },
  60_000,
);

test.skipIf(!here || !Bun.which("npm"))(
  "the launcher says which platform package is missing when npm installed none",
  () => {
    const out = join(dir, "wrapper-only");
    const tarballs = pack(writePackages(join(dir, "nowhere"), out, "0.0.3"), out);
    const prefix = join(dir, "prefix-wrapper-only");
    Bun.spawnSync(["npm", "install", "-g", "--prefix", prefix, "--no-audit", "--no-fund", "--loglevel=error", "--offline", ...tarballs]);
    const run = Bun.spawnSync([join(prefix, "bin", "pairtty"), "--version"], { stdout: "pipe", stderr: "pipe" });
    expect(run.exitCode).toBe(1);
    expect(run.stderr.toString()).toContain(`the package ${here} is not installed`);
  },
  60_000,
);

test("npm-pack with no assets directory prints its usage and exits 2", () => {
  const r = Bun.spawnSync(["bun", "scripts/npm-pack.ts"], { cwd: ROOT, stdout: "pipe", stderr: "pipe" });
  expect(r.exitCode).toBe(2);
  expect(r.stderr.toString()).toBe("usage: bun scripts/npm-pack.ts <assets dir> [out dir]\n");
});

test.skipIf(!Bun.which("npm"))(
  "npm-pack warns when it finds no release binary, and prints the one tarball it packed",
  () => {
    const assets = join(dir, "empty-assets");
    mkdirSync(assets, { recursive: true });
    const r = Bun.spawnSync(["bun", "scripts/npm-pack.ts", assets], { cwd: ROOT, stdout: "pipe", stderr: "pipe" });
    const { version } = JSON.parse(readFileSync(join(ROOT, "packages/cli/package.json"), "utf8"));
    expect(r.exitCode).toBe(0);
    expect(r.stderr.toString()).toBe(`warning: no release binary found in ${assets}; only the wrapper was packed\n`);
    expect(r.stdout.toString()).toBe(`${join(assets, "npm", `pairtty-${version}.tgz`)}\n`);
  },
  60_000,
);
