import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { REGISTRY, build, headingId, rewriteLink, splitReadme } from "../scripts/site.ts";

const ROOT = join(import.meta.dir, "..");
const README = readFileSync(join(ROOT, "README.md"), "utf8");

describe("the built site", () => {
  let out = "";
  const read = (path: string) => readFileSync(join(out, path), "utf8");
  const htmlFiles = () => [...new Bun.Glob("**/*.html").scanSync({ cwd: out, dot: true })].sort();
  const land = (from: string, url: string) => {
    const [path, fragment] = url.split("#") as [string, string | undefined];
    if (!path) return { file: from, fragment };
    let target = resolve(dirname(join(out, from)), path);
    if (path.endsWith("/") || (existsSync(target) && statSync(target).isDirectory())) target = join(target, "index.html");
    return { file: relative(out, target), fragment };
  };
  const links = (html: string) => [...html.matchAll(/\b(?:href|src|srcset)="([^"]*)"/g)].map((m) => m[1]!);
  const navLinks = (html: string) =>
    [...html.matchAll(/<ul data-group="[^"]*"[^>]*>(.*?)<\/ul>/gs)].flatMap((m) => [...m[1]!.matchAll(/<a [^>]*>/g)].map((a) => a[0]));

  beforeAll(() => {
    out = mkdtempSync(join(tmpdir(), "pairtty-site-"));
    build(ROOT, out);
  });
  afterAll(() => rmSync(out, { recursive: true, force: true }));

  test("every registry page exists and its title holds the README heading", () => {
    for (const { slug, heading } of REGISTRY) {
      const title = /<title>(.*?)<\/title>/.exec(read(`docs/${slug}/index.html`))?.[1];
      expect(title).toContain(heading);
    }
  });

  test("every relative href and src lands on a file in the site, and every fragment on an id there", () => {
    const broken: string[] = [];
    for (const file of htmlFiles()) {
      for (const url of links(read(file))) {
        if (/^(?:https?:|mailto:)/.test(url)) continue;
        const { file: target, fragment } = land(file, url);
        if (target.startsWith("..") || !existsSync(join(out, target))) broken.push(`${file}: ${url} -> ${target} is missing`);
        else if (fragment && !read(target).includes(`id="${fragment}"`)) broken.push(`${file}: ${url} -> ${target} has no id ${fragment}`);
      }
    }
    expect(broken).toEqual([]);
    expect(htmlFiles().length).toBeGreaterThan(REGISTRY.length);
  });

  test("every SVG the README shows is in screenshots/", () => {
    const svgs = [...README.matchAll(/docs\/screenshots\/([\w.-]+\.svg)/g)].map((m) => m[1]!);
    expect(svgs).toContain("pair.svg");
    for (const svg of svgs) expect(existsSync(join(out, "screenshots", svg))).toBe(true);
  });

  test("the nav on every docs page lists every registry page and marks only the page itself", () => {
    const docs = htmlFiles().filter((f) => f.startsWith("docs/"));
    for (const file of docs) {
      const anchors = navLinks(read(file));
      const targets = anchors.map((a) => land(file, /href="([^"]*)"/.exec(a)![1]!).file);
      for (const { slug } of REGISTRY) expect(targets).toContain(`docs/${slug}/index.html`);
      const current = anchors.filter((a) => a.includes('aria-current="page"')).map((a) => land(file, /href="([^"]*)"/.exec(a)![1]!).file);
      expect(current.every((f) => f === file)).toBe(true);
    }
    for (const { slug } of REGISTRY) expect(read(`docs/${slug}/index.html`)).toContain('aria-current="page"');
  });

  test("a lifted ### becomes its own page and leaves its parent", () => {
    const viewer = read("docs/viewer/index.html");
    expect(/<(h[12])[^>]*>([^<]*)<\/\1>/.exec(viewer)?.[2]).toBe("Viewer: mouse and keys");
    expect(viewer).toContain("Top / bottom");
    expect(read("docs/use/index.html")).not.toContain("Top / bottom");
    expect(/<(h[12])[^>]*>([^<]*)<\/\1>/.exec(read("docs/packages/index.html"))?.[2]).toBe("Packages");
  });

  test("a build replaces what was in the output directory", () => {
    writeFileSync(join(out, "stale.html"), "");
    const again = Bun.spawnSync(["bun", "scripts/site.ts", "--out", out], { cwd: ROOT, stdout: "pipe", stderr: "pipe" });
    expect(again.exitCode).toBe(0);
    expect(again.stdout.toString()).toBe(`wrote ${htmlFiles().filter((f) => f.startsWith("docs/")).length} docs pages to ${out}\n`);
    expect(existsSync(join(out, "stale.html"))).toBe(false);
    expect(existsSync(join(out, ".nojekyll"))).toBe(true);
    expect(existsSync(join(out, "docs-shell.html"))).toBe(false);
  });
});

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
    expect(intro.startsWith("<picture>")).toBe(true);
    expect(intro).toContain("site/src/logo-light.svg");
    expect(intro).toContain("docs/screenshots/pair.svg");
    expect(intro).not.toContain("## Install");
  });

  test("an unknown README heading fails the build and names the heading", () => {
    expect(() => splitReadme(`${README}\n## Foo\n\nbar\n`)).toThrow(/Foo/);
  });

  test("a README section that appears twice fails the build", () => {
    expect(() => splitReadme(`${README}\n## License\n\nagain\n`)).toThrow('README heading "## License" appears twice');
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
    ["packages/ui/src/registry.view.tsx", "https://github.com/Shinyaigeek/pairtty/blob/main/packages/ui/src/registry.view.tsx"],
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

describe("building from a changed tree", () => {
  const tree = mkdtempSync(join(tmpdir(), "pairtty-site-tree-"));
  const out = join(tree, "out");
  afterAll(() => rmSync(tree, { recursive: true, force: true }));
  beforeAll(() => {
    for (const p of ["README.md", "CHANGELOG.md", "docs/adr", "docs/screenshots", "site/src"]) cpSync(join(ROOT, p), join(tree, p), { recursive: true });
  });
  const edit = (path: string, change: (text: string) => string) => {
    const before = readFileSync(join(tree, path), "utf8");
    writeFileSync(join(tree, path), change(before));
    return () => writeFileSync(join(tree, path), before);
  };
  const adr = (name: string, text: string) => {
    writeFileSync(join(tree, "docs/adr", name), text);
    return () => rmSync(join(tree, "docs/adr", name));
  };

  test("an ADR's front matter shows as a quote under its title, and its title names the page", () => {
    const undo = adr("9999-a-test-decision.md", "---\nstatus: superseded\n---\n# A test decision\n\nBody.\n");
    try {
      build(tree, out);
      const page = readFileSync(join(out, "docs/adr/9999-a-test-decision/index.html"), "utf8");
      expect(page).toContain("<title>9999 A test decision");
      expect(page).toMatch(/<h1 id="a-test-decision">A test decision<\/h1>\n<blockquote>\n<p>status: superseded<\/p>/);
      expect(readFileSync(join(out, "docs/adr/index.html"), "utf8")).toContain("9999 A test decision</a>");
    } finally {
      undo();
    }
  });

  test("an ADR with no title fails the build and names the file", () => {
    const undo = adr("9998-untitled.md", "No heading here.\n");
    try {
      expect(() => build(tree, out)).toThrow('docs/adr/9998-untitled.md has no "# " title');
    } finally {
      undo();
    }
  });

  test("a repeated heading on one page gets a numbered id", () => {
    const undo = adr("9997-twice.md", "# Twice\n\n## Why\n\n## Why\n");
    try {
      build(tree, out);
      const page = readFileSync(join(out, "docs/adr/9997-twice/index.html"), "utf8");
      expect(page).toContain('<h2 id="why">Why</h2>');
      expect(page).toContain('<h2 id="why-1">Why</h2>');
    } finally {
      undo();
    }
  });

  test("a link no rule covers fails the build and names the file it is in", () => {
    const undo = edit("CHANGELOG.md", (t) => `${t}\n[notes](notes/todo.md)\n`);
    try {
      expect(() => build(tree, out)).toThrow("CHANGELOG.md: link notes/todo.md matches no rule in LINK_RULES");
    } finally {
      undo();
    }
  });

  test("a slot the shell names that the build does not fill fails the build", () => {
    const undo = edit("site/src/docs-shell.html", (t) => t.replace("{{title}}", "{{title}}{{author}}"));
    try {
      expect(() => build(tree, out)).toThrow("site/src/docs-shell.html has {{author}}; the slots are title, content, nav, prefix, source");
    } finally {
      undo();
    }
  });

  test("--out with no directory is an error", () => {
    const run = Bun.spawnSync(["bun", "scripts/site.ts", "--out"], { cwd: ROOT, stdout: "pipe", stderr: "pipe" });
    expect(run.exitCode).not.toBe(0);
    expect(run.stderr.toString()).toContain("--out needs a directory");
  });
});
