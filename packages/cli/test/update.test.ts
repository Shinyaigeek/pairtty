import { expect, test } from "bun:test";
import { assetName, managedBy, parseRelease } from "../src/update/update.model.ts";

test("pairtty update hands an npm or Homebrew install back to that package manager", () => {
  expect(managedBy("/usr/local/lib/node_modules/pairtty/node_modules/pairtty-linux-x64/bin/pairtty")).toEqual({
    manager: "npm",
    command: "npm install -g pairtty@latest",
  });
  expect(managedBy("/home/u/.npm-global/lib/node_modules/pairtty-darwin-arm64/bin/pairtty")?.manager).toBe("npm");
  expect(managedBy("/opt/homebrew/Cellar/pairtty/0.1.0/bin/pairtty")).toEqual({ manager: "Homebrew", command: "brew upgrade pairtty" });
  expect(managedBy("/home/linuxbrew/.linuxbrew/Cellar/pairtty/0.1.0/bin/pairtty")?.manager).toBe("Homebrew");
});

test("pairtty update keeps a binary install.sh or a release download put in place", () => {
  expect(managedBy("/home/u/.local/bin/pairtty")).toBeUndefined();
  expect(managedBy("/home/u/src/pairtty/dist/pairtty")).toBeUndefined();
  expect(managedBy("/home/u/node_modules/other/bin/pairtty")).toBeUndefined();
});

test("a release build exists for Linux and macOS on x64 and arm64 only", () => {
  expect(assetName("linux", "x64")).toBe("pairtty-linux-x64");
  expect(assetName("darwin", "arm64")).toBe("pairtty-darwin-arm64");
  expect(assetName("win32", "x64")).toBeUndefined();
  expect(assetName("linux", "ia32")).toBeUndefined();
});

test("parseRelease keeps the tag and every asset with a name and a download url", () => {
  const release = parseRelease({
    tag_name: "v0.2.0",
    assets: [
      { name: "pairtty-linux-x64", browser_download_url: "https://example.test/bin" },
      { name: "no-url" },
      { browser_download_url: "https://example.test/no-name" },
      null,
    ],
  });
  expect(release).toEqual({ tag: "v0.2.0", assets: new Map([["pairtty-linux-x64", "https://example.test/bin"]]) });
});

test.each([null, "v0.2.0", {}, { tag_name: 2, assets: [] }, { tag_name: "v0.2.0" }, { tag_name: "v0.2.0", assets: {} }])("parseRelease rejects %p", (json) => {
  expect(parseRelease(json)).toBeUndefined();
});
