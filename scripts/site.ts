// The documentation site: README.md split into pages by REGISTRY, plus the CHANGELOG and the ADRs, written into site/dist.
// Usage: bun run site [--out <dir>]
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { Marked } from "marked";

export type NavGroup = "Start" | "Use" | "Language" | "Extend" | "Internals" | "Project";
export type Source = { file: "README.md" | "CHANGELOG.md" | `docs/adr/${string}` };
/** One `## ` section of the README with its `### ` children, or a `### ` lifted out of one. `slug` is its GitHub anchor. */
export type Section = { title: string; slug: string; markdown: string };
export type Page = { slug: string; title: string; group: NavGroup; html: string; source: Source };

/** `liftedFrom` names the slug of the page a `### ` heading is taken out of to become a page of its own. */
type Entry = { heading: string; slug: string; group: NavGroup; liftedFrom?: string };

export const REGISTRY: readonly Entry[] = [
  { heading: "Install", slug: "install", group: "Start" },
  { heading: "Use", slug: "use", group: "Use" },
  { heading: "Viewer: mouse and keys", slug: "viewer", group: "Use", liftedFrom: "use" },
  { heading: "OpenUI Lang", slug: "openui-lang", group: "Language" },
  { heading: "Adding a component", slug: "adding-a-component", group: "Extend" },
  { heading: "Feedback", slug: "feedback", group: "Use" },
  { heading: "Config", slug: "config", group: "Extend" },
  { heading: "Agents", slug: "agents", group: "Start" },
  { heading: "Images", slug: "images", group: "Internals" },
  { heading: "How react-lang reaches Ink", slug: "internals", group: "Internals" },
  { heading: "Numbers", slug: "numbers", group: "Internals" },
  { heading: "Development", slug: "development", group: "Project" },
  { heading: "Packages", slug: "packages", group: "Project", liftedFrom: "development" },
  { heading: "Limits", slug: "limits", group: "Internals" },
  { heading: "Contributing", slug: "contributing", group: "Project" },
  { heading: "License", slug: "license", group: "Project" },
];

export const headingId = (text: string) =>
  text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N} _-]/gu, "")
    .replace(/ /g, "-");

/** For each line, whether it is Markdown outside a fenced code block, where a `#` starts a heading. */
function proseLines(lines: string[]): boolean[] {
  let fence = "";
  return lines.map((line) => {
    const run = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (!fence) {
      if (run) fence = run[1]!;
      return !run;
    }
    if (run && run[1]![0] === fence[0] && run[1]!.length >= fence.length && !run[2]!.trim()) fence = "";
    return false;
  });
}

export function splitSections(markdown: string, depth: number): { head: string; sections: Section[] } {
  const marker = `${"#".repeat(depth)} `;
  const lines = markdown.split("\n");
  const prose = proseLines(lines);
  const head: string[] = [];
  const parts: { title: string; lines: string[] }[] = [];
  lines.forEach((line, i) => {
    if (prose[i] && line.startsWith(marker))
      parts.push({
        title: line
          .slice(marker.length)
          .replace(/\s+#+\s*$/, "")
          .trim(),
        lines: [],
      });
    (parts.at(-1)?.lines ?? head).push(line);
  });
  return { head: head.join("\n"), sections: parts.map((p) => ({ title: p.title, slug: headingId(p.title), markdown: p.lines.join("\n") })) };
}

function promote(markdown: string): string {
  const lines = markdown.split("\n");
  const prose = proseLines(lines);
  return lines.map((line, i) => (prose[i] && /^#{2,6} /.test(line) ? line.slice(1) : line)).join("\n");
}

/** The parent keeps everything before the `### heading`; the lifted section is the rest, promoted one level. */
function lift(parent: Section, heading: string): [Section, Section] | undefined {
  const { head, sections } = splitSections(parent.markdown, 3);
  const at = sections.findIndex((s) => s.title === heading);
  if (at < 0) return undefined;
  const kept = [head, ...sections.slice(0, at).map((s) => s.markdown)].join("\n");
  const moved = sections.slice(at).map((s) => s.markdown);
  return [
    { ...parent, markdown: kept },
    { title: heading, slug: headingId(heading), markdown: promote(moved.join("\n")) },
  ];
}

/** The README's intro and one section per REGISTRY entry, in REGISTRY order. Throws on any heading the two disagree on. */
export function splitReadme(readme: string): { intro: string; pages: { entry: Entry; section: Section }[] } {
  const { head, sections } = splitSections(readme, 2);
  const found = new Map<string, Section>();
  const problems: string[] = [];
  for (const section of sections) {
    const entry = REGISTRY.find((e) => !e.liftedFrom && e.heading === section.title);
    if (!entry) problems.push(`README heading "## ${section.title}" is not in REGISTRY in scripts/site.ts; add it to give it a page`);
    else if (found.has(entry.slug)) problems.push(`README heading "## ${section.title}" appears twice`);
    else found.set(entry.slug, section);
  }
  for (const entry of REGISTRY) {
    if (!entry.liftedFrom) {
      if (!found.has(entry.slug)) problems.push(`REGISTRY has "## ${entry.heading}" and the README has no such heading`);
      continue;
    }
    const parent = found.get(entry.liftedFrom);
    const split = parent && lift(parent, entry.heading);
    if (!split) {
      problems.push(`REGISTRY lifts "### ${entry.heading}" out of "${entry.liftedFrom}" and the README has no such heading there`);
      continue;
    }
    found.set(entry.liftedFrom, split[0]);
    found.set(entry.slug, split[1]);
  }
  if (problems.length) throw new Error(problems.join("\n"));
  return { intro: head, pages: REGISTRY.map((entry) => ({ entry, section: found.get(entry.slug)! })) };
}

const BLOB = "https://github.com/Shinyaigeek/pairtty/blob/main/";
export const pageHref = (slug: string, prefix: string) => `${prefix}docs/${slug ? `${slug}/` : ""}`;

type Target = { slug: string; fragment: string | null };
export type LinkContext = { prefix: string; ownIds: ReadonlySet<string>; anchors: ReadonlyMap<string, Target> };

/** Every relative link a source may hold. A link no rule matches fails the build. */
const LINK_RULES: { match: RegExp; to: (m: RegExpExecArray, prefix: string) => string }[] = [
  { match: /^(?:https?:\/\/|mailto:)/, to: (m) => m.input },
  { match: /^docs\/screenshots\/([^/]+\.svg)$/, to: (m, prefix) => `${prefix}screenshots/${m[1]}` },
  { match: /^site\/src\/([^/]+)$/, to: (m, prefix) => `${prefix}${m[1]}` },
  { match: /^docs\/adr\/README\.md$/, to: (_, prefix) => pageHref("adr", prefix) },
  { match: /^docs\/adr\/([^/]+)\.md$/, to: (m, prefix) => pageHref(`adr/${m[1]}`, prefix) },
  { match: /^CHANGELOG\.md$/, to: (_, prefix) => pageHref("changelog", prefix) },
  { match: /^(?:(?:examples|packages|scripts|skills)\/.+|install\.sh|LICENSE|CONTRIBUTING\.md|SECURITY\.md)$/, to: (m) => BLOB + m[0] },
];

export function rewriteLink(url: string, { prefix, ownIds, anchors }: LinkContext): string {
  if (url.startsWith("#")) {
    const id = url.slice(1);
    if (ownIds.has(id)) return url;
    const target = anchors.get(id);
    if (!target) throw new Error(`link ${url} names no heading on this page or in the README`);
    return pageHref(target.slug, prefix) + (target.fragment ? `#${target.fragment}` : "");
  }
  const hash = url.indexOf("#");
  const [path, fragment] = hash < 0 ? [url, ""] : [url.slice(0, hash), url.slice(hash)];
  for (const rule of LINK_RULES) {
    const m = rule.match.exec(path);
    if (m) return rule.to(m, prefix) + fragment;
  }
  throw new Error(`link ${url} matches no rule in LINK_RULES in scripts/site.ts`);
}

const ROOT = join(import.meta.dir, "..");
const EDIT = "https://github.com/Shinyaigeek/pairtty/edit/main/";
const GROUPS: readonly NavGroup[] = ["Start", "Use", "Language", "Extend", "Internals", "Project"];
const SHELL = "docs-shell.html";

type Rendered = Page & { ids: string[] };

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const unescapeHtml = (s: string) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");

/** HTML with an id on every heading, GitHub style, and headings raised `raise` levels so a README section opens with an h1. */
function render(markdown: string, raise = 0): { html: string; ids: string[] } {
  const ids: string[] = [];
  const seen = new Map<string, number>();
  const marked = new Marked({
    gfm: true,
    renderer: {
      heading({ tokens, depth }) {
        const inner = this.parser.parseInline(tokens);
        const base = headingId(unescapeHtml(inner.replace(/<[^>]*>/g, "")));
        const n = seen.get(base) ?? 0;
        seen.set(base, n + 1);
        const id = n ? `${base}-${n}` : base;
        ids.push(id);
        const level = Math.max(1, depth - raise);
        return `<h${level} id="${id}">${inner}</h${level}>\n`;
      },
    },
  });
  return { html: marked.parse(markdown, { async: false }), ids };
}

const outPath = (slug: string) => (slug ? `docs/${slug}/index.html` : "docs/index.html");
const prefixOf = (slug: string) => "../".repeat(outPath(slug).split("/").length - 1);

function adrPages(root: string): { index: Rendered; pages: Rendered[] } {
  const files = readdirSync(join(root, "docs/adr"))
    .filter((f) => /^\d{4}-.+\.md$/.test(f))
    .sort();
  const pages = files.map((file): Rendered => {
    const text = readFileSync(join(root, "docs/adr", file), "utf8");
    const front = /^---\n([\s\S]*?)\n---\n/.exec(text);
    const body = front ? text.slice(front[0].length) : text;
    const title = /^# (.+)$/m.exec(body)?.[1];
    if (!title) throw new Error(`docs/adr/${file} has no "# " title`);
    const status = front ? `\n> ${front[1]!.trim()}\n` : "";
    const markdown = body.replace(/^# .+\n/m, (h) => h + status);
    return {
      slug: `adr/${basename(file, ".md")}`,
      title: `${file.slice(0, 4)} ${title}`,
      group: "Project",
      source: { file: `docs/adr/${file}` },
      ...render(markdown),
    };
  });
  const list = files.map((file, i) => `- [${pages[i]!.title}](docs/adr/${file})`).join("\n");
  const readme = readFileSync(join(root, "docs/adr/README.md"), "utf8");
  const index = render(`${readme}\n## All decisions\n\n${list}\n`);
  return { index: { slug: "adr", title: "Decisions", group: "Project", source: { file: "docs/adr/README.md" }, ...index }, pages };
}

type Anchors = Map<string, Target>;

/** Every page of the site, the nav pages first, in nav order, and where each README anchor now lives. */
function sitePages(root: string): { nav: Rendered[]; all: Rendered[]; anchors: Anchors } {
  const { intro, pages } = splitReadme(readFileSync(join(root, "README.md"), "utf8"));
  const overview: Rendered = { slug: "", title: "Overview", group: "Start", source: { file: "README.md" }, ...render(intro) };
  const fromReadme = pages.map(({ entry, section }): Rendered => ({
    slug: entry.slug,
    title: section.title,
    group: entry.group,
    source: { file: "README.md" },
    ...render(section.markdown, 1),
  }));
  const anchors: Anchors = new Map(pages.map(({ entry, section }) => [section.slug, { slug: entry.slug, fragment: null }]));
  // GitHub dedupes repeated headings across the whole README, so an unsuffixed anchor means the first one.
  for (const page of [overview, ...fromReadme]) for (const id of page.ids) if (!anchors.has(id)) anchors.set(id, { slug: page.slug, fragment: id });
  const changelog: Rendered = {
    slug: "changelog",
    title: "Changelog",
    group: "Project",
    source: { file: "CHANGELOG.md" },
    ...render(readFileSync(join(root, "CHANGELOG.md"), "utf8")),
  };
  const adr = adrPages(root);
  const nav = [overview, ...fromReadme, changelog, adr.index].sort((a, b) => GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group));
  return { nav, all: [...nav, ...adr.pages], anchors };
}

function navHtml(nav: Page[], current: string, prefix: string): string {
  return GROUPS.map((group) => {
    const items = nav
      .filter((p) => p.group === group)
      .map((p) => `<li><a href="${pageHref(p.slug, prefix)}"${p.slug === current ? ' aria-current="page"' : ""}>${escapeHtml(p.title)}</a></li>`);
    return `<ul data-group="${group}" aria-label="${group}">${items.join("")}</ul>`;
  }).join("\n");
}

const SLOTS = ["title", "content", "nav", "prefix", "source"] as const;
type Slot = (typeof SLOTS)[number];
const isSlot = (s: string): s is Slot => (SLOTS as readonly string[]).includes(s);

/** One pass, so a `{{...}}` inside the README's own text is never taken for a slot. */
function fill(shell: string, values: Record<Slot, string>): string {
  return shell.replace(/\{\{(\w+)\}\}/g, (_, slot: string) => {
    if (!isSlot(slot)) throw new Error(`site/src/${SHELL} has {{${slot}}}; the slots are ${SLOTS.join(", ")}`);
    return values[slot];
  });
}

/** Builds the whole site into `out`, replacing whatever was there. Returns the number of docs pages. */
export function build(root: string, out: string): number {
  const src = join(root, "site/src");
  const shell = readFileSync(join(src, SHELL), "utf8");
  const { nav, all, anchors } = sitePages(root);
  const files = all.map((page) => {
    const prefix = prefixOf(page.slug);
    const ctx = { prefix, ownIds: new Set(page.ids), anchors };
    let content: string;
    try {
      content = page.html.replace(/\b(href|src|srcset)="([^"]*)"/g, (_, attr: string, url: string) => `${attr}="${rewriteLink(url, ctx)}"`);
    } catch (e) {
      throw new Error(`${page.source.file}: ${(e as Error).message}`);
    }
    const source = `<a href="${EDIT}${page.source.file}">Edit on GitHub</a>`;
    return { path: outPath(page.slug), html: fill(shell, { title: escapeHtml(page.title), content, nav: navHtml(nav, page.slug, prefix), prefix, source }) };
  });

  rmSync(out, { recursive: true, force: true });
  cpSync(src, out, { recursive: true, filter: (from) => relative(src, from) !== SHELL });
  mkdirSync(join(out, "screenshots"));
  for (const svg of readdirSync(join(root, "docs/screenshots")).filter((f) => f.endsWith(".svg")))
    cpSync(join(root, "docs/screenshots", svg), join(out, "screenshots", svg));
  for (const file of files) {
    mkdirSync(dirname(join(out, file.path)), { recursive: true });
    writeFileSync(join(out, file.path), file.html);
  }
  writeFileSync(join(out, ".nojekyll"), "");
  return files.length;
}

if (import.meta.main) {
  const at = process.argv.indexOf("--out");
  if (at >= 0 && !process.argv[at + 1]) throw new Error("--out needs a directory");
  const out = at >= 0 ? resolve(process.argv[at + 1]!) : join(ROOT, "site/dist");
  console.log(`wrote ${build(ROOT, out)} docs pages to ${out}`);
}
