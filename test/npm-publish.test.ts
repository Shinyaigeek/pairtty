import { afterAll, expect, test } from "bun:test";
import { lookup, plan, report, type OnRegistry } from "../scripts/npm-publish.ts";

const PACKAGES = ["pairtty-linux-x64", "pairtty-darwin-arm64", "pairtty"].map((name) => ({ name, tarball: `/out/${name}-1.2.3.tgz` }));
const actions = (state: Record<string, OnRegistry>) => plan(PACKAGES, (name) => state[name]!).map((s) => s.action);

test("a release after the first publishes every package", () => {
  expect(actions({ "pairtty-linux-x64": "other-versions", "pairtty-darwin-arm64": "other-versions", pairtty: "other-versions" })).toEqual([
    "publish",
    "publish",
    "publish",
  ]);
});

test("a rerun after a partial publish skips what is on npm and publishes the rest", () => {
  expect(actions({ "pairtty-linux-x64": "this-version", "pairtty-darwin-arm64": "other-versions", pairtty: "other-versions" })).toEqual([
    "skip",
    "publish",
    "publish",
  ]);
});

test("the first release leaves every package to be published by hand", () => {
  expect(actions({ "pairtty-linux-x64": "absent", "pairtty-darwin-arm64": "absent", pairtty: "absent" })).toEqual(["by-hand", "by-hand", "by-hand"]);
});

test("the wrapper waits while a platform package it depends on is not on npm", () => {
  expect(actions({ "pairtty-linux-x64": "other-versions", "pairtty-darwin-arm64": "absent", pairtty: "other-versions" })).toEqual([
    "publish",
    "by-hand",
    "by-hand",
  ]);
});

test("a package left for a hand publish is a warning that names its tarball", () => {
  const lines = report(
    plan(PACKAGES, () => "absent"),
    "1.2.3",
  );
  expect(lines[0]).toStartWith("::warning title=Publish pairtty-linux-x64 by hand::");
  expect(lines[0]).toContain("npm publish pairtty-linux-x64-1.2.3.tgz --access public");
});

const registry = Bun.serve({
  port: 0,
  fetch(req) {
    const name = new URL(req.url).pathname.slice(1);
    if (name === "known") return Response.json({ versions: { "1.0.0": {} } });
    return new Response("{}", { status: name === "broken" ? 500 : 404 });
  },
});
afterAll(() => registry.stop(true));
const url = `http://localhost:${registry.port}`;

test("lookup tells a package npm has never seen from one that lacks only this version", async () => {
  expect(await lookup("unknown", "1.0.0", url)).toBe("absent");
  expect(await lookup("known", "1.0.0", url)).toBe("this-version");
  expect(await lookup("known", "1.0.1", url)).toBe("other-versions");
});

test("lookup stops on an answer it cannot read, so a registry outage is not taken for a first release", async () => {
  expect(lookup("broken", "1.0.0", url)).rejects.toThrow("answered 500");
});
