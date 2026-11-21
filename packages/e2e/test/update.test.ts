import { afterEach, expect, test } from "bun:test";
import { chmodSync, copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PAIRTTY, ROOT, useSandbox, type Result } from "../src/harness.ts";

const box = useSandbox();
const compiled = !!process.env.PAIRTTY_BIN;
const TARGETS = ["linux-x64", "linux-arm64", "darwin-x64", "darwin-arm64"];
const FAKE = (v: string) => `#!/bin/sh\necho fake pairtty ${v}\n`;
const sha256 = (s: string) => new Bun.CryptoHasher("sha256").update(s).digest("hex");

const servers: Bun.Server<undefined>[] = [];
afterEach(() => {
  for (const s of servers.splice(0)) s.stop(true);
});

function fakeReleaseApi(tags: string[], opts: { badChecksums?: boolean } = {}) {
  const asked: string[] = [];
  const server: Bun.Server<undefined> = Bun.serve({
    port: 0,
    fetch(req): Response {
      const path = new URL(req.url).pathname;
      asked.push(path);
      const tag = path === "/releases/latest" ? tags[0] : /^\/releases\/tags\/(.+)$/.exec(path)?.[1];
      if (tag && tags.includes(tag))
        return Response.json({
          tag_name: tag,
          assets: TARGETS.flatMap((t) => [`pairtty-${t}`, `pairtty-${t}.sha256`]).map((name) => ({
            name,
            browser_download_url: `${server.url}download/${tag}/${name}`,
          })),
        });
      const m = /^\/download\/v([^/]+)\/(pairtty-[a-z0-9-]+?)(\.sha256)?$/.exec(path);
      if (m) return new Response(m[3] ? `${sha256(opts.badChecksums ? "x" : FAKE(m[1]!))}  ${m[2]}\n` : FAKE(m[1]!));
      return new Response("Not Found", { status: 404 });
    },
  });
  servers.push(server);
  return { url: `${server.url}releases`, asked };
}

async function run(bin: string[], args: string[], releaseUrl: string, env: Record<string, string> = {}): Promise<Result> {
  const proc = Bun.spawn([...bin, ...args], {
    env: { ...box.current.env, PAIRTTY_RELEASE_URL: releaseUrl, ...env },
    cwd: ROOT,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
  return { code: await proc.exited, out, err };
}

function installed() {
  const dir = join(box.current.home, "bin");
  mkdirSync(dir);
  const bin = join(dir, "pairtty");
  copyFileSync(process.env.PAIRTTY_BIN!, bin);
  chmodSync(bin, 0o755);
  return { dir, bin, bytes: () => readFileSync(bin) };
}

const current = () => box.current.cli(["--version"]).out.trim();

test("update refuses a binary from a source checkout and downloads nothing", async () => {
  const api = fakeReleaseApi(["v9.9.9"]);
  const r = await run(PAIRTTY, ["update"], api.url);
  expect(r.code).toBe(1);
  expect(r.err).toMatch(/pairtty: .*source.*instead\./);
  expect(api.asked).toEqual([]);
});

test.each(["--version=", "--version 1.2", "--version"])("update %s refuses a pin that is not a version", async (flag) => {
  const api = fakeReleaseApi(["v9.9.9"]);
  const r = await run(PAIRTTY, ["update", ...flag.split(" ")], api.url);
  expect(r.code).toBe(1);
  expect(r.err).toStartWith("pairtty: --version needs a release like v0.2.0");
  expect(api.asked).toEqual([]);
});

test.skipIf(!compiled)("update replaces the binary with a newer release and prints old -> new", async () => {
  const at = installed();
  writeFileSync(join(at.dir, ".pairtty.update.99999"), "left by an interrupted update");
  const api = fakeReleaseApi(["v9.9.9"]);
  const r = await run([at.bin], ["update"], api.url);
  expect(r).toMatchObject({ code: 0, out: `${current()} -> 9.9.9\n` });
  expect(Bun.spawnSync([at.bin]).stdout.toString()).toBe("fake pairtty 9.9.9\n");
  expect(readdirSync(at.dir)).toEqual(["pairtty"]);
});

test.skipIf(!compiled)("update on the latest release says so, exits 0 and leaves the binary alone", async () => {
  const at = installed();
  const before = at.bytes();
  const api = fakeReleaseApi([`v${current()}`]);
  const r = await run([at.bin], ["update"], api.url);
  expect(r).toMatchObject({ code: 0, out: `pairtty ${current()} is up to date\n` });
  expect(at.bytes().equals(before)).toBe(true);
  expect(api.asked).toEqual(["/releases/latest"]);
});

test.skipIf(!compiled)("update on the latest release names a newer plugin that has no release yet", async () => {
  const at = installed();
  const root = join(box.current.home, "plugin");
  box.current.file("plugin/.claude-plugin/plugin.json", JSON.stringify({ name: "pairtty", version: "99.0.0" }));
  const r = await run([at.bin], ["update"], fakeReleaseApi([`v${current()}`]).url, { PAIRTTY_PLUGIN_ROOT: root });
  expect(r).toMatchObject({ code: 0, out: `pairtty ${current()} is up to date; the plugin's version 99.0.0 has no release yet\n` });
});

test.skipIf(!compiled || process.getuid!() === 0)("update in a directory it cannot write says what to do and leaves the binary alone", async () => {
  const at = installed();
  const before = at.bytes();
  chmodSync(at.dir, 0o555);
  try {
    const r = await run([at.bin], ["update"], fakeReleaseApi(["v9.9.9"]).url);
    expect(r.code).toBe(1);
    expect(r.err).toContain(`cannot write ${at.dir}`);
    expect(r.err).toContain("PAIRTTY_INSTALL_DIR");
    expect(at.bytes().equals(before)).toBe(true);
  } finally {
    chmodSync(at.dir, 0o755);
  }
});

test.skipIf(!compiled)("update keeps the binary when the download does not match its checksum", async () => {
  const at = installed();
  const before = at.bytes();
  const r = await run([at.bin], ["update"], fakeReleaseApi(["v9.9.9"], { badChecksums: true }).url);
  expect(r.code).toBe(1);
  expect(r.err).toMatch(/does not match pairtty-\S+\.sha256 in release v9\.9\.9; .* was not changed/);
  expect(at.bytes().equals(before)).toBe(true);
  expect(readdirSync(at.dir)).toEqual(["pairtty"]);
});

test.skipIf(!compiled)("update --version installs the named release, and names one that does not exist", async () => {
  const at = installed();
  const api = fakeReleaseApi(["v9.9.9", "v9.9.8"]);
  expect(await run([at.bin], ["update", "--version", "v1.2.3"], api.url)).toMatchObject({ code: 1, err: "pairtty: there is no release v1.2.3\n" });
  expect(await run([at.bin], ["update", "--version", "9.9.8"], api.url)).toMatchObject({ code: 0, out: `${current()} -> 9.9.8\n` });
  expect(Bun.spawnSync([at.bin]).stdout.toString()).toBe("fake pairtty 9.9.8\n");
});

test.skipIf(!compiled)("update --version on an older release installs it and says it is a downgrade", async () => {
  const at = installed();
  const r = await run([at.bin], ["update", "--version", "v0.0.1"], fakeReleaseApi(["v9.9.9", "v0.0.1"]).url);
  expect(r).toMatchObject({ code: 0, out: `${current()} -> 0.0.1 (downgrade)\n` });
  expect(Bun.spawnSync([at.bin]).stdout.toString()).toBe("fake pairtty 0.0.1\n");
});

test.skipIf(!compiled)("update before any release is published says so", async () => {
  const at = installed();
  const r = await run([at.bin], ["update"], fakeReleaseApi([]).url);
  expect(r).toMatchObject({ code: 1, err: "pairtty: no release has been published yet\n" });
});
