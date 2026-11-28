import { afterAll, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { assetName } from "../packages/cli/src/update/update.repository.ts";

const ROOT = join(import.meta.dir, "..");
const dir = mkdtempSync(join(tmpdir(), "pairtty-install-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function install(uname: { s: string; m: string }, env: Record<string, string>) {
  const fake = join(dir, `uname-${uname.s}-${uname.m}`);
  mkdirSync(fake, { recursive: true });
  writeFileSync(join(fake, "uname"), `#!/bin/sh\ncase "$1" in -s) echo ${uname.s} ;; -m) echo ${uname.m} ;; esac\n`);
  chmodSync(join(fake, "uname"), 0o755);
  const r = Bun.spawnSync(["sh", join(ROOT, "install.sh")], { env: { ...process.env, PATH: `${fake}:${process.env.PATH}`, ...env } });
  return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
}

test.each([
  ["Linux", "x86_64", "linux", "x64"],
  ["Linux", "aarch64", "linux", "arm64"],
  ["Darwin", "x86_64", "darwin", "x64"],
  ["Darwin", "arm64", "darwin", "arm64"],
])("install.sh on %s %s fetches the asset pairtty update names for %s %s", (s, m, platform, arch) => {
  const r = install({ s, m }, { PAIRTTY_BASE_URL: `file://${dir}/no-such-release`, PAIRTTY_INSTALL_DIR: join(dir, "bin") });
  const url = /^downloading (\S+)$/m.exec(r.out)?.[1];
  expect(url && basename(url)).toBe(assetName(platform, arch)!);
});

test("install.sh and pairtty update both refuse an OS without a build", () => {
  expect(install({ s: "FreeBSD", m: "x86_64" }, { PAIRTTY_INSTALL_DIR: join(dir, "bin") }).err).toContain("no build for FreeBSD");
  expect(assetName("freebsd", "x64")).toBeUndefined();
  expect(assetName("linux", "ia32")).toBeUndefined();
});

function release(name: string, body: string, sum: string) {
  const rel = join(dir, name);
  mkdirSync(rel, { recursive: true });
  writeFileSync(join(rel, "pairtty-linux-x64"), body);
  writeFileSync(join(rel, "pairtty-linux-x64.sha256"), `${sum}  pairtty-linux-x64\n`);
  return `file://${rel}`;
}
const sha256 = (s: string) => new Bun.CryptoHasher("sha256").update(s).digest("hex");

test("install.sh installs an asset that matches its checksum", () => {
  const bin = join(dir, "good-bin");
  const r = install({ s: "Linux", m: "x86_64" }, { PAIRTTY_BASE_URL: release("good", "#!/bin/sh\n", sha256("#!/bin/sh\n")), PAIRTTY_INSTALL_DIR: bin });
  expect(r.code).toBe(0);
  expect(readFileSync(join(bin, "pairtty"), "utf8")).toBe("#!/bin/sh\n");
  expect(readdirSync(bin)).toEqual(["pairtty"]);
});

test("install.sh installs nothing when the asset does not match its checksum", () => {
  const bin = join(dir, "bad-bin");
  const r = install({ s: "Linux", m: "x86_64" }, { PAIRTTY_BASE_URL: release("bad", "#!/bin/sh\n", sha256("something else")), PAIRTTY_INSTALL_DIR: bin });
  expect(r.code).not.toBe(0);
  expect(r.err).toContain("does not match pairtty-linux-x64.sha256");
  expect(existsSync(join(bin, "pairtty"))).toBe(false);
  expect(readdirSync(bin)).toEqual([]);
});

test("install.sh installs nothing when the release has no checksum file", () => {
  const rel = join(dir, "unsummed");
  mkdirSync(rel, { recursive: true });
  writeFileSync(join(rel, "pairtty-linux-x64"), "#!/bin/sh\n");
  const bin = join(dir, "unsummed-bin");
  const r = install({ s: "Linux", m: "x86_64" }, { PAIRTTY_BASE_URL: `file://${rel}`, PAIRTTY_INSTALL_DIR: bin });
  expect(r.code).not.toBe(0);
  expect(r.err).toContain("no pairtty-linux-x64.sha256 next to");
  expect(readdirSync(bin)).toEqual([]);
});
