// The documentation site: README.md split into pages by REGISTRY, plus the CHANGELOG and the ADRs, written into site/dist.
// Usage: bun run site [--out <dir>]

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
