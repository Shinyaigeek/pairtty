import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { REGISTRY, headingId, rewriteLink, splitReadme } from "../scripts/site.ts";

const ROOT = join(import.meta.dir, "..");
const README = readFileSync(join(ROOT, "README.md"), "utf8");

describe("README to pages", () => {
  test("every registry entry comes from the README, lifts included", () => {
    const { pages } = splitReadme(README);
    expect(pages.map((p) => p.entry.heading)).toEqual(REGISTRY.map((e) => e.heading));
    const viewer = pages.find((p) => p.entry.slug === "viewer")!.section;
    expect(viewer.markdown.startsWith("## Viewer: mouse and keys\n")).toBe(true);
    const use = pages.find((p) => p.entry.slug === "use")!.section;
    expect(use.markdown).not.toContain("Viewer: mouse and keys");
    expect(use.markdown).not.toContain("Top / bottom");
  });

  test("the intro is everything before the first section", () => {
    const { intro } = splitReadme(README);
    expect(intro.startsWith("# pairtty\n")).toBe(true);
    expect(intro).toContain("docs/screenshots/hero.svg");
    expect(intro).not.toContain("## Install");
  });

  test("an unknown README heading fails the build and names the heading", () => {
    expect(() => splitReadme(`${README}\n## Foo\n\nbar\n`)).toThrow(/Foo/);
  });

  test("a registry heading missing from the README fails the build", () => {
    expect(() => splitReadme(README.replace("\n## Limits\n", "\n## Limitations\n"))).toThrow(/Limits/);
    expect(() => splitReadme(README.replace("### Packages", "### Package layout"))).toThrow(/Packages/);
  });

  test("a ## inside a fenced block is not a heading", () => {
    const { pages } = splitReadme(README.replace("## Install\n", "## Install\n\n```md\n## Not a section\n```\n"));
    expect(pages[0]!.section.markdown).toContain("## Not a section");
  });
});

describe("heading ids", () => {
  test("follow GitHub's anchors", () => {
    expect(headingId("Viewer: mouse and keys")).toBe("viewer-mouse-and-keys");
    expect(headingId("How react-lang reaches Ink")).toBe("how-react-lang-reaches-ink");
    expect(headingId("OpenUI Lang")).toBe("openui-lang");
    expect(headingId("[Unreleased]")).toBe("unreleased");
  });
});

describe("link rewriting", () => {
  const anchors = new Map([
    ["config", { slug: "config", fragment: null }],
    ["from-source", { slug: "install", fragment: "from-source" }],
  ]);
  const ctx = { prefix: "../../", ownIds: new Set(["use", "viewer-intro"]), anchors };
  const cases: [string, string][] = [
    ["docs/screenshots/hero.svg", "../../screenshots/hero.svg"],
    ["docs/adr/README.md", "../../docs/adr/"],
    ["docs/adr/0019-readme-images-are-svg-from-a-script.md", "../../docs/adr/0019-readme-images-are-svg-from-a-script/"],
    ["CHANGELOG.md", "../../docs/changelog/"],
    ["#config", "../../docs/config/"],
    ["#from-source", "../../docs/install/#from-source"],
    ["#viewer-intro", "#viewer-intro"],
    ["examples/diagram.oui", "https://github.com/Shinyaigeek/pairtty/blob/main/examples/diagram.oui"],
    ["packages/ui/src/registry.tsx", "https://github.com/Shinyaigeek/pairtty/blob/main/packages/ui/src/registry.tsx"],
    ["scripts/build.ts", "https://github.com/Shinyaigeek/pairtty/blob/main/scripts/build.ts"],
    ["skills/pairtty", "https://github.com/Shinyaigeek/pairtty/blob/main/skills/pairtty"],
    ["install.sh", "https://github.com/Shinyaigeek/pairtty/blob/main/install.sh"],
    ["LICENSE", "https://github.com/Shinyaigeek/pairtty/blob/main/LICENSE"],
    ["CONTRIBUTING.md", "https://github.com/Shinyaigeek/pairtty/blob/main/CONTRIBUTING.md"],
    ["SECURITY.md", "https://github.com/Shinyaigeek/pairtty/blob/main/SECURITY.md"],
    ["https://openui.com", "https://openui.com"],
    ["http://example.com/a.md", "http://example.com/a.md"],
  ];
  for (const [from, to] of cases) test(`${from} -> ${to}`, () => expect(rewriteLink(from, ctx)).toBe(to));

  test("an unknown relative link or anchor fails the build", () => {
    expect(() => rewriteLink("notes/todo.md", ctx)).toThrow(/notes\/todo\.md/);
    expect(() => rewriteLink("#nowhere", ctx)).toThrow(/#nowhere/);
  });
});
