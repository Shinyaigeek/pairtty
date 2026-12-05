import { afterAll, afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runUpdate } from "../src/update/update.repository.ts";
import { sandbox } from "./sandbox.ts";

const box = sandbox("update");
const NEW = new TextEncoder().encode("#!/bin/sh\necho new\n");
const sha = (b: Uint8Array) => new Bun.CryptoHasher("sha256").update(b).digest("hex");

let routes: Record<string, () => Response> = {};
const asked: string[] = [];
const server = Bun.serve({
  port: 0,
  fetch(req) {
    const path = new URL(req.url).pathname;
    asked.push(path);
    return routes[path]?.() ?? new Response("not found", { status: 404 });
  },
});
afterAll(() => server.stop(true));
const url = (path: string) => new URL(path, server.url).href;

const release = (tag: string, assets: Record<string, string>) => () =>
  Response.json({ tag_name: tag, assets: Object.entries(assets).map(([name, path]) => ({ name, browser_download_url: url(path) })) });
const full = (tag: string) => release(tag, { "pairtty-linux-x64": "/dl/bin", "pairtty-linux-x64.sha256": "/dl/sum", "pairtty-darwin-arm64": "/dl/other" });

let out: { log: string[]; error: string[] };
let spies: { mockRestore(): void }[] = [];
beforeEach(() => {
  box.reset();
  process.env.PAIRTTY_RELEASE_URL = url("/releases");
  routes = { "/dl/bin": () => new Response(NEW), "/dl/sum": () => new Response(`${sha(NEW)}  pairtty-linux-x64\n`) };
  asked.length = 0;
  out = { log: [], error: [] };
  spies = (["log", "error"] as const).map((k) => spyOn(console, k).mockImplementation((...a: unknown[]) => void out[k].push(a.join(" "))));
});
afterEach(() => {
  for (const s of spies) s.mockRestore();
});

function installed(rel = "bin/pairtty") {
  const path = join(box.tmp(), rel);
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, "old", { mode: 0o755 });
  return path;
}
const host = (execPath: string, over: Partial<{ platform: string; arch: string; main: string }> = {}) => ({
  platform: "linux",
  arch: "x64",
  main: "/$bunfs/root/pairtty",
  execPath,
  ...over,
});

test("an update downloads the release binary, checks its sha256 and swaps it in place", async () => {
  const path = installed();
  writeFileSync(join(path, "..", ".pairtty.update.123"), "left by a killed update");
  routes["/releases/latest"] = full("v0.2.0");
  expect(await runUpdate("0.1.0", undefined, undefined, host(path))).toBe(0);
  expect(readFileSync(path)).toEqual(Buffer.from(NEW));
  expect(statSync(path).mode & 0o777).toBe(0o755);
  expect(readdirSync(join(path, ".."))).toEqual(["pairtty"]);
  expect(out.log).toEqual(["0.1.0 -> 0.2.0"]);
  expect(out.error).toEqual([`downloading ${url("/dl/bin")}`]);
});

test("--version pins a release, with or without its v, and an older pin is a downgrade", async () => {
  const path = installed();
  routes["/releases/tags/v0.0.9"] = full("v0.0.9");
  expect(await runUpdate("0.1.0", "0.0.9", undefined, host(path))).toBe(0);
  expect(asked[0]).toBe("/releases/tags/v0.0.9");
  expect(out.log).toEqual(["0.1.0 -> 0.0.9 (downgrade)"]);
  expect(readFileSync(path)).toEqual(Buffer.from(NEW));
});

test("the same or an older latest release leaves the binary alone and says it is up to date", async () => {
  const path = installed();
  routes["/releases/latest"] = full("v0.1.0");
  expect(await runUpdate("0.1.0", undefined, undefined, host(path))).toBe(0);
  routes["/releases/latest"] = full("v0.0.9");
  expect(await runUpdate("0.1.0", undefined, "0.3.0", host(path))).toBe(0);
  expect(await runUpdate("0.1.0", undefined, "0.0.1", host(path))).toBe(0);
  expect(out.log).toEqual([
    "pairtty 0.1.0 is up to date",
    "pairtty 0.1.0 is up to date; the plugin's version 0.3.0 has no release yet",
    "pairtty 0.1.0 is up to date",
  ]);
  expect(readFileSync(path, "utf8")).toBe("old");
  expect(asked.filter((p) => p.startsWith("/dl/"))).toEqual([]);
});

test.each([
  ["a platform with no release build", host("/x", { platform: "win32" }), "there is no release build for win32 x64; build from source instead"],
  ["a run from source", host("/x", { main: "/src/cli.command.ts" }), "pairtty runs from source (/src/cli.command.ts), so there is no binary to update"],
  ["an npm install", host("/lib/node_modules/pairtty-linux-x64/bin/pairtty"), "was installed by npm. Run npm install -g pairtty@latest instead."],
  ["a Homebrew install", host("/opt/homebrew/Cellar/pairtty/0.1.0/bin/pairtty"), "was installed by Homebrew. Run brew upgrade pairtty instead."],
])("%s is refused before any request", async (_name, h, message) => {
  expect(await runUpdate("0.1.0", undefined, undefined, h)).toBe(1);
  expect(out.error).toEqual([expect.stringContaining(message)]);
  expect(out.error[0]).toStartWith("pairtty: ");
  expect(asked).toEqual([]);
});

test("a binary built in a checkout's dist, or in a directory it cannot write, is refused", async () => {
  const built = installed("checkout/dist/pairtty");
  writeFileSync(join(built, "..", "..", "package.json"), "{}");
  expect(await runUpdate("0.1.0", undefined, undefined, host(built))).toBe(1);
  expect(out.error[0]).toContain("was built from a source checkout. Run git pull and bun run build in");

  const locked = installed("locked/pairtty");
  chmodSync(join(locked, ".."), 0o555);
  try {
    expect(await runUpdate("0.1.0", undefined, undefined, host(locked))).toBe(1);
  } finally {
    chmodSync(join(locked, ".."), 0o755);
  }
  expect(out.error[1]).toContain(`cannot write ${join(locked, "..")}, so ${locked} cannot be replaced`);
  expect(asked).toEqual([]);
});

test.each([
  ["no release yet", "/releases/latest", undefined, () => new Response("", { status: 404 }), "no release has been published yet"],
  ["no such pinned release", "/releases/tags/v9.9.9", "v9.9.9", () => new Response("", { status: 404 }), "there is no release v9.9.9"],
  [
    "a rate limit",
    "/releases/latest",
    undefined,
    () => new Response("", { status: 403 }),
    "answered HTTP 403; GitHub allows 60 unauthenticated API requests an hour",
  ],
  ["too many requests", "/releases/latest", undefined, () => new Response("", { status: 429 }), "answered HTTP 429; GitHub allows"],
  ["a server error", "/releases/latest", undefined, () => new Response("", { status: 500 }), "/releases/latest answered HTTP 500"],
  ["a body that is not JSON", "/releases/latest", undefined, () => new Response("<html>"), "cannot reach "],
  ["JSON that is not a release", "/releases/latest", undefined, () => Response.json({ message: "hi" }), "/releases/latest did not return a release"],
  ["a tag that is not a version", "/releases/latest", undefined, release("nightly", {}), "release tag nightly is not a version"],
  [
    "no binary for this platform",
    "/releases/latest",
    undefined,
    release("v0.2.0", { "pairtty-linux-x64.sha256": "/dl/sum" }),
    "release v0.2.0 has no pairtty-linux-x64",
  ],
  ["no checksum", "/releases/latest", undefined, release("v0.2.0", { "pairtty-linux-x64": "/dl/bin" }), "release v0.2.0 has no pairtty-linux-x64.sha256"],
])("%s fails and leaves the binary alone", async (_name, path, pin, respond, message) => {
  const bin = installed();
  routes[path] = respond;
  expect(await runUpdate("0.1.0", pin, undefined, host(bin))).toBe(1);
  expect(out.error.at(-1)).toContain(message);
  expect(readFileSync(bin, "utf8")).toBe("old");
});

test("a failed download or a checksum mismatch leaves the binary alone", async () => {
  const bin = installed();
  routes["/releases/latest"] = full("v0.2.0");
  routes["/dl/sum"] = () => new Response("", { status: 502 });
  expect(await runUpdate("0.1.0", undefined, undefined, host(bin))).toBe(1);
  expect(out.error.at(-1)).toBe(`pairtty: download failed: ${url("/dl/sum")} answered HTTP 502; ${bin} was not changed`);

  routes["/dl/sum"] = () => new Response(`${"0".repeat(64)}  pairtty-linux-x64\n`);
  expect(await runUpdate("0.1.0", undefined, undefined, host(bin))).toBe(1);
  expect(out.error.at(-1)).toBe(`pairtty: pairtty-linux-x64 does not match pairtty-linux-x64.sha256 in release v0.2.0; ${bin} was not changed`);
  expect(readFileSync(bin, "utf8")).toBe("old");
  expect(readdirSync(join(bin, ".."))).toEqual(["pairtty"]);
});

test("a binary path that cannot be renamed over is reported and leaves no temporary file", async () => {
  const dir = join(box.tmp(), "bin");
  mkdirSync(join(dir, "pairtty"), { recursive: true });
  routes["/releases/latest"] = full("v0.2.0");
  expect(await runUpdate("0.1.0", undefined, undefined, host(join(dir, "pairtty")))).toBe(1);
  expect(out.error.at(-1)).toStartWith(`pairtty: cannot replace ${join(dir, "pairtty")}: `);
  expect(readdirSync(dir)).toEqual(["pairtty"]);
  expect(existsSync(join(dir, "pairtty"))).toBe(true);
});
