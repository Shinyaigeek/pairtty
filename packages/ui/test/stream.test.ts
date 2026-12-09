import { expect, test } from "bun:test";
import { imageFiles } from "../src/image.repository.ts";
import type { ImageFiles } from "../src/render/render.model.ts";
import { renderDoc, renderStream } from "../src/render/render.view.tsx";
import { EXAMPLES, exampleFiles, stripAnsi } from "./helpers.ts";

const WIDTH = 40;
const stream = (src: string, files: ImageFiles = imageFiles) => {
  const { layout, diagnostics } = renderStream(src, WIDTH, { baseDir: "/", files, images: { w: 9, h: 18 } });
  return { lines: layout.lines.map((l) => stripAnsi(l).trimEnd()), statements: layout.anchors.map((a) => a.id as string).sort(), diagnostics };
};
const strict = (src: string, files: ImageFiles = imageFiles) =>
  renderDoc(src, WIDTH, { baseDir: "/", files, images: { w: 9, h: 18 } }).lines.map((l) => stripAnsi(l).trimEnd());

// Appendix A of the OpenUI spec at the chunk boundaries of its fixture streaming/001-worked-example, with pairtty's KV in place of Metric.
const APPENDIX_A = [
  "root = Stack([header, kpis])\nheader = Te",
  'xt("Tickets", "muted")\nkpis = Stack([open',
  ', closed])\nopen = KV([["Open", "" + @Count(@Filter(tickets.rows, "status", "==", "open"))]])\n',
  'closed = KV([["Closed", "8"]])\ntickets = Query("listTickets", {}, { rows: [] })\n',
];

test("each chunk of the spec's worked example draws what has arrived, with no hole for what has not and no diagnostic", () => {
  const frames = APPENDIX_A.map((_, i) => stream(APPENDIX_A.slice(0, i + 1).join("")));
  expect(frames).toEqual([
    { lines: [], statements: ["root"], diagnostics: [] },
    { lines: ["Tickets", ""], statements: ["header", "kpis", "root"], diagnostics: [] },
    { lines: ["Tickets", "", "Open  0"], statements: ["header", "kpis", "open", "root"], diagnostics: [] },
    { lines: ["Tickets", "", "Open  0", "", "Closed  8"], statements: ["closed", "header", "kpis", "open", "root"], diagnostics: [] },
  ]);
  expect(frames.at(-1)!.lines).toEqual(strict(APPENDIX_A.join("")));
});

test("an unknown component in a statement that has arrived is a diagnostic, and the statements around it are drawn", () => {
  const src = `root = Stack([a, b, c])\na = Text("one")\nb = Nope("x")\nc = Text("three")\n`;
  expect(stream(src)).toEqual({
    lines: ["one", "", "three"],
    statements: ["a", "c", "root"],
    diagnostics: [{ code: "unknown-component", statement: "b", message: "unknown component `Nope`" }],
  });
  expect(() => strict(src)).toThrow('Unknown component "Nope"');
});

test("the statement still arriving gives no diagnostic for what the next chunk may complete", () => {
  const head = `root = Stack([a, b])\na = Text("one")\n`;
  for (const tail of ["b = Tex", 'b = Tex("thr', 'b = Table(["x"]', 'b = Callout("hi", "wa', 'b = Card([Callout("hi", "wa'])
    expect(stream(head + tail).diagnostics, tail).toEqual([]);
  expect(stream(`${head}b = Tex("thr`)).toEqual({ lines: ["one"], statements: ["a", "root"], diagnostics: [] });
  expect(stream(`${head}b = Table(["x"])\n`).diagnostics).toEqual([
    { code: "missing-required", statement: "b", message: expect.stringContaining("Table") as unknown as string },
  ]);
});

const unreadable: ImageFiles = {
  exists: () => true,
  pngSize: () => {
    throw new Error("EACCES: permission denied, open '/shot.png'");
  },
};
const THROWS = `root = Stack([a, b, c])\na = Text("one")\nb = Image("/shot.png")\nc = Text("three")\n`;

test("a component that throws while a stream is open costs its own block and is named in a diagnostic", () => {
  expect(stream(THROWS, unreadable)).toEqual({
    lines: ["one", "", "three"],
    statements: ["a", "c", "root"],
    diagnostics: [{ code: "render-error", statement: "b", message: "Image could not be drawn: EACCES: permission denied, open '/shot.png'" }],
  });
});

test("a component that throws in a finished doc is reported by react-lang, so the strict draw fails with its name", () => {
  expect(() => strict(THROWS, unreadable)).toThrow("Component Image render failed: EACCES: permission denied, open '/shot.png'");
});

const STEP = 53;

test("every example file cut anywhere draws without throwing, and whole it draws what the strict draw does", () => {
  for (const { name, src } of exampleFiles()) {
    const opts = { baseDir: EXAMPLES, files: imageFiles };
    for (let end = 0; end < src.length; end += STEP) expect(() => renderStream(src.slice(0, end), 80, opts), `${name} cut at ${end}`).not.toThrow();
    const whole = renderStream(src, 80, opts);
    expect(whole.diagnostics, name).toEqual([]);
    expect(whole.layout.lines, name).toEqual(renderDoc(src, 80, opts).lines);
  }
});

test("a stream whose root has not arrived, or is cut inside its name, shows no problem", () => {
  expect(stream('title = "Plan"\n').diagnostics).toEqual([]);
  expect(stream('a = Text("one")\nroot = Sta').diagnostics).toEqual([]);
  expect(stream('a = Text("one")\n').diagnostics).toEqual([]);
});

test("an example cut at any seventh character shows no problem, since every cut is a healthy stream", () => {
  const src = exampleFiles().find((f) => f.name === "structured")!.src;
  const withProblems = Array.from({ length: Math.ceil(src.length / 7) }, (_, i) => src.slice(0, (i + 1) * 7)).filter((cut) => stream(cut).diagnostics.length);
  expect(withProblems).toEqual([]);
});
