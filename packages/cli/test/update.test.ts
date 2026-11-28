import { expect, test } from "bun:test";
import { managedBy } from "../src/update/update.repository.ts";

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
