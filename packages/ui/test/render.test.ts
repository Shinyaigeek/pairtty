import { describe, expect, test } from "bun:test";
import { check } from "../src/lang/lang.usecase.ts";
import { formatErrors } from "../src/lang/lang.model.ts";
import { COMPONENTS } from "../src/registry.view.tsx";
import { imageFiles } from "../src/image.repository.ts";
import { renderDoc } from "../src/render/render.view.tsx";
import { strWidth } from "../src/text/width.model.ts";
import { EXAMPLES, exampleFiles, ROOT, stripAnsi, WIDTHS } from "./helpers.ts";

const JA = "日本語のとても長いラベルが入っても枠からはみ出さないことを確認する";

const STRESS: Record<string, string> = {
  layout: `root = Stack([Heading("${JA}"), Heading("${JA}", 2), Text("${JA}${JA}"), Row([Card([Text("${JA}")], "${JA}"), Card([Text("x")], "見出し")]), Separator("${JA}"), Separator(), Callout("${JA}", "warn", "${JA}"), Callout("${JA}${JA}")])`,
  structured: `root = Stack([Table(["名前", "説明", "状態"], [["サービス${JA}", "${JA}", "ok"], ["a", "b", "c"]], "${JA}"), Table(["a","b","c","d","e","f","g","h","i","j","k","l"], [["1","2","3","4","5","6","7","8","9","10","11","12"]]), List(["${JA}", "    ${JA}"], true), KV([["${JA}", "${JA}"], ["短い", "値"]]), Steps([["${JA}", "doing", "${JA}"], ["b", "todo"]]), Tree("ルート/\n  ${JA}/\n    ${JA}.ts"), Compare([["案A${JA}", ["${JA}"], ["${JA}"]], ["案B", ["速い"]]])])`,
  diagram: `root = Stack([Flow([["入力", "${JA}", "${JA}"], ["${JA}", "出力"], ["入力", "出力", "直接"]]), Flow([["a", "b", "とても長い矢印ラベル"], ["b", "c"], ["c", "a", "戻り"]], null, "LR")])`,
  charts: `root = Stack([BarChart([["${JA}", 10], ["b", 0.5]], "${JA}", "件"), Sparkline([1, 5, 2, 8, 3, 9, 1, 5, 2, 8, 3, 9, 1, 5, 2, 8, 3, 9, 1, 5, 2, 8, 3, 9, 1, 5, 2, 8, 3, 9, 1, 5, 2, 8, 3, 9, 1, 5, 2, 8, 3, 9, 1, 5, 2, 8, 3, 9], "${JA}"), LineChart([["系列${JA}", [1, 2, 3]], ["b", [3, 1, 2]]], "${JA}", null, ["${JA}", "${JA}"])])`,
  code: `root = Stack([Code("ts", "const s = '${JA}${JA}'; // ${JA}", "${JA}"), Diff("+${JA}${JA}\\n-${JA}", "${JA}")])`,
  interactive: `root = Stack([pick])\npick = Choice("${JA}", ["${JA}", "短い"], true)`,
  media: `root = Image("examples/assets/pairtty.png", "${JA}")`,
};

function assertFits(src: string, baseDir: string, label: string) {
  const r = check(src, { baseDir });
  if (!r.ok) throw new Error(`${label} does not validate:\n${formatErrors(r.errors)}`);
  for (const w of WIDTHS)
    for (const images of [false, { w: 9, h: 18 }] as const) {
      const out = renderDoc(src, w, {
        baseDir,
        files: imageFiles,
        images,
        onOverflow: (line, cw) => {
          throw new Error(`${label} @${w}: drew ${strWidth(line)} cells into ${cw}: ${line}`);
        },
      });
      out.lines.forEach((l, i) => {
        const cells = strWidth(stripAnsi(l));
        if (cells > w) throw new Error(`${label} @${w}${images ? " (images)" : ""} line ${i} is ${cells} cells: ${stripAnsi(l)}`);
      });
      for (const im of out.images) expect(im.col + im.cols).toBeLessThanOrEqual(w);
    }
}

describe("no line exceeds the width (wide chars count as 2 cells)", () => {
  for (const c of COMPONENTS) test(`component example: ${c.name}`, () => assertFits(c.example, ROOT, c.name));
  for (const { name, src } of exampleFiles()) test(`examples/${name}.oui`, () => assertFits(src, EXAMPLES, name));
  for (const [name, src] of Object.entries(STRESS)) test(`japanese stress: ${name}`, () => assertFits(src, ROOT, name));
});

test("every component is used by some example file, and every group has one", () => {
  const all = exampleFiles()
    .map((f) => f.src)
    .join("\n");
  expect(COMPONENTS.map((c) => c.name).filter((n) => !new RegExp(`\\b${n}\\(`).test(all))).toEqual([]);
  const files = new Set(exampleFiles().map((f) => f.name));
  for (const g of new Set(COMPONENTS.map((c) => c.group))) expect(files.has(g)).toBe(true);
});

test("statements report the rows they occupy, nested ones inside their parent", () => {
  const out = renderDoc(`root = Stack([head, box])\nhead = Heading("Hi")\nbox = Card([body], "T")\nbody = Text("one two three four five six", "muted")`, 20, {
    baseDir: ROOT,
    files: imageFiles,
  });
  const at = Object.fromEntries(out.anchors.map((a) => [a.id, [a.start, a.end]]));
  expect(at).toEqual({ root: [0, out.lines.length], head: [0, 2], box: [3, 3 + 4], body: [4, 6] });
  expect(stripAnsi(out.lines[4]!)).toContain("one two three");
});

test("an image in kitty mode reports its placement and draws placeholder cells", () => {
  const out = renderDoc(`root = Stack([t, img])\nt = Text("above")\nimg = Image("examples/assets/pairtty.png", "cap", 20)`, 60, {
    baseDir: ROOT,
    files: imageFiles,
    images: { w: 9, h: 18 },
  });
  expect(out.images).toHaveLength(1);
  const im = out.images[0]!;
  expect(im).toMatchObject({ line: 2, col: 0, cols: 20 });
  expect(out.lines.slice(im.line, im.line + im.rows).every((l) => l.includes("\u{10EEEE}"))).toBe(true);
  expect(stripAnsi(out.lines[im.line + im.rows]!)).toBe("cap");
});

test("Choice reports a click target per option and one for its send button", () => {
  const out = renderDoc(`root = Stack([t, p])\nt = Text("above")\np = Choice("Q?", ["日本語の長い選択肢がここで折り返す", "B"], true)`, 20, {
    baseDir: ROOT,
    files: imageFiles,
  });
  const at = out.regions.map((r) => [r.id, r.action, r.start, r.end, r.left, r.right]);
  expect(at).toEqual([
    ["p", "option:0", 3, 6, 0, 20],
    ["p", "option:1", 6, 7, 0, 20],
    ["p", "send", 7, 8, 0, 6],
  ]);
  expect(stripAnsi(out.lines[7]!)).toStartWith("[Send]");
});
