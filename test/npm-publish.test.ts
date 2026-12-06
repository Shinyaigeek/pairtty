import { afterAll, expect, test } from "bun:test";
import { lookup, plan, report, served, staged, waitUntilServed, type OnRegistry } from "../scripts/npm-publish.ts";

const PACKAGES = ["pairtty-linux-x64", "pairtty-darwin-arm64", "pairtty"].map((name) => ({ name, tarball: `/out/${name}-1.2.3.tgz` }));
const actions = (state: Record<string, OnRegistry>) => plan(PACKAGES, (name) => state[name]!).map((s) => s.action);

test("a release after the first stages every package", () => {
  expect(actions({ "pairtty-linux-x64": "other-versions", "pairtty-darwin-arm64": "other-versions", pairtty: "other-versions" })).toEqual([
    "stage",
    "stage",
    "stage",
  ]);
});

test("a rerun after a partial publish skips what is on npm and stages the rest", () => {
  expect(actions({ "pairtty-linux-x64": "this-version", "pairtty-darwin-arm64": "other-versions", pairtty: "other-versions" })).toEqual([
    "skip",
    "stage",
    "stage",
  ]);
});

test("the first release leaves every package to be published by hand", () => {
  expect(actions({ "pairtty-linux-x64": "absent", "pairtty-darwin-arm64": "absent", pairtty: "absent" })).toEqual(["by-hand", "by-hand", "by-hand"]);
});

test("the wrapper waits while a platform package it depends on is not on npm", () => {
  expect(actions({ "pairtty-linux-x64": "other-versions", "pairtty-darwin-arm64": "absent", pairtty: "other-versions" })).toEqual([
    "stage",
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
    if (name === "known/-/known-1.0.0.tgz") return new Response(null);
    if (name === "broken/-/broken-1.0.0.tgz") return new Response(null, { status: 500 });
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

test("served tells a tarball npm hands out from one it does not have yet", async () => {
  expect(await served("known", "1.0.0", url)).toBe(true);
  expect(await served("known", "1.0.1", url)).toBe(false);
  expect(served("broken", "1.0.0", url)).rejects.toThrow("answered 500");
});

test("the wait ends when the last tarball is served, and asks again only about the ones still missing", async () => {
  const asked: string[] = [];
  let pauses = 0;
  const isServed = async (name: string) => {
    asked.push(name);
    return name === "a" || pauses >= 2;
  };
  await waitUntilServed(["a", "b"], isServed, 5, async () => void pauses++);
  expect(pauses).toBe(2);
  expect(asked).toEqual(["a", "b", "b", "b"]);
});

test("the wait gives up after its tries and names the tarballs npm still does not serve", async () => {
  let pauses = 0;
  const wait = waitUntilServed(
    ["a", "b"],
    async (name) => name === "a",
    3,
    async () => void pauses++,
  );
  expect(wait).rejects.toThrow("npm does not serve the tarball of b yet");
  await wait.catch(() => {});
  expect(pauses).toBe(2);
});

test("a version npm refuses because it is already staged counts as staged, and any other failure stops the run", () => {
  expect(staged(0, "")).toBe("staged");
  const refusal = `npm error code E409\nnpm error 409 Conflict - POST https://registry.npmjs.org/-/stage/package/pairtty-linux-x64 - Cannot stage previously published version "0.1.2".`;
  expect(staged(1, refusal)).toBe("already-staged");
  expect(staged(1, "npm error 403 OIDC permission denied for this action")).toBeUndefined();
});
