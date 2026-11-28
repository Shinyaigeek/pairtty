import { describe, expect, test } from "bun:test";
import { inline } from "../src/text/inline.model.ts";
import { inlineMarkdown, parseMarkdown } from "../src/text/markdown.model.ts";
import { strWidth } from "../src/text/width.model.ts";
import { plainRender } from "./helpers.ts";

const item = (text: string, depth = 0) => ({ depth, text });
const num = (text: string, number: number, depth = 0) => ({ depth, text, number });
const list = (...items: { depth: number; text: string; number?: number }[]) => ({ kind: "list" as const, items });

describe("parseMarkdown blocks", () => {
  test("ATX headings keep their level and drop closing hashes", () => {
    expect(parseMarkdown("# One\n## Two ##\n###### Six")).toEqual([
      { kind: "heading", level: 1, text: "One" },
      { kind: "heading", level: 2, text: "Two" },
      { kind: "heading", level: 6, text: "Six" },
    ]);
  });

  test("paragraph lines join with a space; a blank line or a new block ends them", () => {
    expect(parseMarkdown("one\ntwo\n\nthree\n# Four")).toEqual([
      { kind: "paragraph", text: "one two" },
      { kind: "paragraph", text: "three" },
      { kind: "heading", level: 1, text: "Four" },
    ]);
  });

  test("bullet and numbered lists, and a marker switch at the top level starts a new list", () => {
    expect(parseMarkdown("- a\n* b\n+ c\n1. one\n2) two")).toEqual([list(item("a"), item("b"), item("c")), list(num("one", 1), num("two", 2))]);
  });

  test("each item carries its own marker, so ordered and bullet levels nest either way", () => {
    expect(parseMarkdown("- step\n  1. sub\n  2. sub")).toEqual([list(item("step"), num("sub", 1, 1), num("sub", 2, 1))]);
    expect(parseMarkdown("1. a\n   - b\n2. c")).toEqual([list(num("a", 1), item("b", 1), num("c", 2))]);
  });

  test("an ordered list counts up from its first written number", () => {
    expect(parseMarkdown("3. x\n1. y")).toEqual([list(num("x", 3), num("y", 4))]);
  });

  test("a fence inside a list ends the list and loses the item's indent", () => {
    expect(parseMarkdown("1. Install\n\n   ```sh\n   npm i\n   ```\n\n2. Run")).toEqual([
      list(num("Install", 1)),
      { kind: "code", lang: "sh", text: "npm i" },
      list(num("Run", 2)),
    ]);
  });

  test("the source's common indent is removed and a leading tab counts as four spaces", () => {
    expect(parseMarkdown("    - a\n    - b\n      - c")).toEqual([list(item("a"), item("b"), item("c", 1))]);
    expect(parseMarkdown("- a\n\t- b")).toEqual([list(item("a"), item("b", 1))]);
  });

  test("a numbered line interrupts a paragraph only when it starts at 1", () => {
    expect(parseMarkdown("in\n2024. The year")).toEqual([{ kind: "paragraph", text: "in 2024. The year" }]);
    expect(parseMarkdown("a\n1. b")).toEqual([{ kind: "paragraph", text: "a" }, list(num("b", 1))]);
  });

  test("setext underlines make headings, and a --- with nothing above stays a rule", () => {
    expect(parseMarkdown("Title\n===\n\nSub\n---\ntext")).toEqual([
      { kind: "heading", level: 1, text: "Title" },
      { kind: "heading", level: 2, text: "Sub" },
      { kind: "paragraph", text: "text" },
    ]);
    expect(parseMarkdown("a\n\n---")).toEqual([{ kind: "paragraph", text: "a" }, { kind: "rule" }]);
  });

  test("a line ending in a backslash or two spaces breaks the line", () => {
    expect(parseMarkdown("one\\\ntwo  \nthree\nfour")).toEqual([{ kind: "paragraph", text: "one\ntwo\nthree four" }]);
    expect(parseMarkdown("> a  \n> b")).toEqual([{ kind: "quote", text: "a\nb" }]);
    expect(parseMarkdown("- a\\\n  b")).toEqual([list(item("a\nb"))]);
  });

  test("an indented line that is not an item continues the previous item", () => {
    expect(parseMarkdown("- first\n  more\n- second")).toEqual([list(item("first more"), item("second"))]);
  });

  test("nesting comes from 2-space and 4-space indents alike", () => {
    expect(parseMarkdown("- a\n  - b\n    - c\n- d")).toEqual([list(item("a"), item("b", 1), item("c", 2), item("d"))]);
    expect(parseMarkdown("1. a\n    1. b\n        1. c\n    2. d\n2. e")).toEqual([
      list(num("a", 1), num("b", 1, 1), num("c", 1, 2), num("d", 2, 1), num("e", 2)),
    ]);
  });

  test("one blank line inside a list keeps it, a paragraph after a blank line ends it", () => {
    expect(parseMarkdown("- a\n\n- b\n\n  more b\n\nafter")).toEqual([list(item("a"), item("b more b")), { kind: "paragraph", text: "after" }]);
  });

  test("a fenced block is verbatim, with the info string's first word as its language", () => {
    expect(parseMarkdown("```sh title=x\n# not a heading\n- not an item\n  **kept**\n```\nafter")).toEqual([
      { kind: "code", lang: "sh", text: "# not a heading\n- not an item\n  **kept**" },
      { kind: "paragraph", text: "after" },
    ]);
  });

  test("a fence closes only on the same character at least as long, and no language gives an empty lang", () => {
    expect(parseMarkdown("~~~~\n```\n~~~\n~~~~~")).toEqual([{ kind: "code", lang: "", text: "```\n~~~" }]);
  });

  test("an unterminated fence runs to the end of the input", () => {
    expect(parseMarkdown("text\n```ts\nconst a = 1;\n\n# still code")).toEqual([
      { kind: "paragraph", text: "text" },
      { kind: "code", lang: "ts", text: "const a = 1;\n\n# still code" },
    ]);
  });

  test("a blockquote joins soft breaks and keeps a blank > line as a paragraph break", () => {
    expect(parseMarkdown("> one\n>two\n>\n> **three**\n\nafter")).toEqual([
      { kind: "quote", text: "one two\n\n**three**" },
      { kind: "paragraph", text: "after" },
    ]);
  });

  test("rules of -, * and _ with optional spaces", () => {
    expect(parseMarkdown("---\n* * *\n___")).toEqual([{ kind: "rule" }, { kind: "rule" }, { kind: "rule" }]);
  });

  test("a pipe table pads nothing, cuts extra cells, and ends at a line without a pipe", () => {
    expect(parseMarkdown("| Name | ＳＴＡＴＥ |\n|:--|--:|\n| api | ＵＰ |\n| w |\n| a | b | c |\nafter")).toEqual([
      { kind: "table", columns: ["Name", "ＳＴＡＴＥ"], rows: [["api", "ＵＰ"], ["w"], ["a", "b"]] },
      { kind: "paragraph", text: "after" },
    ]);
  });

  test("a table header interrupts a paragraph, and its cells take inline markup", () => {
    expect(parseMarkdown("intro\na | *b*\n--- | ---\n1 | 2")).toEqual([
      { kind: "paragraph", text: "intro" },
      { kind: "table", columns: ["a", "_b_"], rows: [["1", "2"]] },
    ]);
  });

  test("table cells split on unescaped pipes only, in code spans too", () => {
    expect(parseMarkdown("a | b\n--|--\n1 | 2 \\| 3 | `x \\| y`")).toEqual([{ kind: "table", columns: ["a", "b"], rows: [["1", "2 | 3"]] }]);
    expect(parseMarkdown("a | b\n--|--\n`x \\| y` | z \\|")).toEqual([{ kind: "table", columns: ["a", "b"], rows: [["`x | y`", "z |"]] }]);
  });

  test("a line of 100k spaces parses in linear time", () => {
    const spaces = " ".repeat(100_000);
    for (const [src, kind] of [
      [`a${spaces}x\nb`, "paragraph"],
      [`# h${spaces}x`, "heading"],
      [`| a |\n|---${spaces}x`, "paragraph"],
    ] as const) {
      const start = performance.now();
      const blocks = parseMarkdown(src);
      expect(performance.now() - start).toBeLessThan(50);
      expect(blocks[0]!.kind).toBe(kind);
    }
  });

  test("a prose line with a pipe over a bare --- is not a table", () => {
    expect(parseMarkdown("with | pipe\n---")).toEqual([{ kind: "heading", level: 2, text: "with | pipe" }]);
    expect(parseMarkdown("with | pipe\n\n---")).toEqual([{ kind: "paragraph", text: "with | pipe" }, { kind: "rule" }]);
  });
});

describe("inlineMarkdown", () => {
  test("bold, emphasis and links", () => {
    expect(inlineMarkdown("**a** __b__ *c* _d_")).toBe("**a** **b** _c_ _d_");
    expect(inlineMarkdown('see [the plan](docs/plan.md) and [x](https://e.x "T")')).toBe("see the plan (docs/plan.md) and x (https://e.x)");
    expect(inlineMarkdown("![logo](a.png) here")).toBe("logo here");
  });

  test("nested emphasis keeps the outer style and drops the inner markers", () => {
    expect(inline(inlineMarkdown("*a **b** c*"))).toEqual([{ text: "a b c", italic: true }]);
    expect(inline(inlineMarkdown("**a *b* c**"))).toEqual([{ text: "a b c", bold: true }]);
    expect(inline(inlineMarkdown("***both***"))).toEqual([{ text: "both", bold: true }]);
    expect(inline(inlineMarkdown("___both___"))).toEqual([{ text: "both", bold: true }]);
  });

  test("a link may sit inside bold", () => {
    expect(inlineMarkdown("**see [x](y)**")).toBe("**see x (y)**");
  });

  test("a link URL reaches the screen as written", () => {
    const shown = (md: string) => inline(inlineMarkdown(md));
    expect(shown("[pkg](src/__init__.py)")).toEqual([{ text: "pkg (src/__init__.py)" }]);
    expect(shown("[x](https://e.x/_a_/b)")).toEqual([{ text: "x (https://e.x/_a_/b)" }]);
    expect(shown("[https://a.b](https://a.b)")).toEqual([{ text: "https://a.b" }]);
    expect(shown("<https://a.b>")).toEqual([{ text: "https://a.b" }]);
  });

  test("a * that cannot open or close emphasis stays literal", () => {
    expect(inlineMarkdown("2 * 3 * 4")).toBe("2 * 3 * 4");
    expect(inlineMarkdown("a*b*c")).toBe("a*b*c");
    expect(inlineMarkdown("*open")).toBe("*open");
  });

  test("a code span keeps its contents untouched", () => {
    expect(inlineMarkdown("`*x* [x](y) \\*` and *y*")).toBe("`*x* [x](y) \\*` and _y_");
  });

  test("escaped characters are literal and take part in no rule", () => {
    expect(inlineMarkdown("\\*not em\\* \\[x\\](y) \\`no code\\` \\\\")).toBe("\\*not em\\* [x](y) \\`no code\\` \\\\");
    expect(inline(inlineMarkdown("\\*\\*not bold\\*\\* and \\_x\\_"))).toEqual([{ text: "**not bold** and _x_" }]);
  });

  test.each([
    ["\\# not a heading", "# not a heading"],
    ["1\\. not a list", "1. not a list"],
    ["\\- not a bullet", "- not a bullet"],
    ["\\> not a quote", "> not a quote"],
    ["a \\| b outside a table", "a | b outside a table"],
    ["\\<tag\\>", "<tag>"],
  ])("an escaped %p draws the bare punctuation", (src, drawn) => {
    const [block] = parseMarkdown(src);
    if (block?.kind !== "paragraph") throw new Error(`parsed as ${block?.kind}`);
    expect(inline(block.text)).toEqual([{ text: drawn }]);
  });

  test("private-use characters such as Nerd Font glyphs come through unchanged", () => {
    expect(inlineMarkdown("icon  and  *end*")).toBe("icon  and  _end_");
  });

  test("emphasis nests in every combination and the outer style wins", () => {
    expect(inline(inlineMarkdown("*a _b_ c*"))).toEqual([{ text: "a b c", italic: true }]);
    expect(inline(inlineMarkdown("_a **b** c_"))).toEqual([{ text: "a b c", italic: true }]);
    expect(inline(inlineMarkdown("*my_ var*"))).toEqual([{ text: "my_ var", italic: true }]);
    expect(inlineMarkdown("**a *b** c*")).toBe("**a \\*b** c*");
    expect(inline(inlineMarkdown("**a *b** c*"))).toEqual([{ text: "a *b", bold: true }, { text: " c*" }]);
  });

  test("a link inside emphasis keeps the emphasis", () => {
    expect(inlineMarkdown("*see [x](y)*")).toBe("_see x (y)_");
  });

  test("a stray * before many bold spans scans in linear time", () => {
    for (const k of [8, 16, 24, 40]) {
      const src = `*Note: ${Array.from({ length: k }, (_, i) => `**item${i}** and`).join(" ")} done`;
      const start = performance.now();
      const out = inlineMarkdown(src);
      expect(performance.now() - start).toBeLessThan(20);
      expect(out).toBe(src);
    }
    const src = `*a${" **b**".repeat(40)}`;
    const start = performance.now();
    const out = inlineMarkdown(src);
    expect(performance.now() - start).toBeLessThan(20);
    expect(out).toBe(src);
  });

  test("thousands of openers that never close scan in linear time", () => {
    for (const src of [" *a".repeat(10_000), " __a".repeat(10_000), " _a *b".repeat(10_000)]) {
      const start = performance.now();
      const out = inlineMarkdown(src);
      expect(performance.now() - start).toBeLessThan(100);
      expect(out).toBe(src);
    }
  });

  test("an escaped marker or a code span before an opener counts as punctuation", () => {
    expect(inline(inlineMarkdown("\\**b*"))).toEqual([{ text: "*" }, { text: "b", italic: true }]);
    expect(inline(inlineMarkdown("`x`*b*"))).toEqual([
      { text: "x", fg: "code" },
      { text: "b", italic: true },
    ]);
  });

  test("unclosed links and autolinks scan in linear time", () => {
    for (const src of ["[a](".repeat(25_000), "<https://a".repeat(25_000)]) {
      const start = performance.now();
      const out = inlineMarkdown(src);
      expect(performance.now() - start).toBeLessThan(50);
      expect(out).toBe(src);
    }
  });
});

const widest = (s: string) => Math.max(...s.split("\n").map(strWidth));

test("a table with wide characters parses and draws within 40 cells", () => {
  const md = "| ＳＥＲＶＩＣＥ | ＮＯＴＥ |\n|---|---|\n| api | ＴＨＩＳＷＩＤＥＮＯＴＥＷＲＡＰＳＩＮＴＨＥＣＥＬＬ |\n| ＷＯＲＫＥＲ | ＮＩＧＨＴＬＹ |";
  expect(parseMarkdown(md)).toEqual([
    {
      kind: "table",
      columns: ["ＳＥＲＶＩＣＥ", "ＮＯＴＥ"],
      rows: [
        ["api", "ＴＨＩＳＷＩＤＥＮＯＴＥＷＲＡＰＳＩＮＴＨＥＣＥＬＬ"],
        ["ＷＯＲＫＥＲ", "ＮＩＧＨＴＬＹ"],
      ],
    },
  ]);
  const out = plainRender(`root = Markdown("${md.replaceAll("\n", "\\n")}")`, 40);
  expect(out).toContain("ＳＥＲＶＩＣＥ");
  expect(out).toContain("ＮＩＧＨＴＬＹ");
  expect(widest(out)).toBeLessThanOrEqual(40);
});

test("a Markdown document draws the same cells as the matching statements", () => {
  const md = `root = Markdown("# T\\n\\nSome **bold** text.\\n\\n- a\\n- b\\n\\n---")`;
  const stmts = `root = Stack([h, p, l, s])\nh = Heading("T")\np = Text("Some **bold** text.")\nl = List(["a", "b"])\ns = Separator()`;
  for (const w of [40, 80]) expect(plainRender(md, w)).toBe(plainRender(stmts, w));
});
