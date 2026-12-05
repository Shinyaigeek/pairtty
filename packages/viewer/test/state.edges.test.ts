import { expect, test } from "bun:test";
import { join } from "node:path";
import type { Doc, DocId } from "@pairtty/store/doc/doc.model";
import { imageFiles } from "@pairtty/ui/image.repository";
import type { Key } from "@pairtty/ui/library.model";
import { strWidth } from "@pairtty/ui/text/width.model";
import { frame } from "../src/frame.view.ts";
import { initial, type Event, type State } from "../src/state/state.model.ts";
import { reduce } from "../src/state/state.usecase.ts";

const REPO = join(import.meta.dir, "../../..");
const SRC = `root = Stack([intro, ttl, notes])
intro = Text("hello needle")
ttl = Input("How long?", "e.g. 24h")
notes = List(["needle one", "two"])`;

function shown(src = SRC, opts: { rows?: number; images?: State["images"] } = {}): State {
  const s0 = initial({ cols: 60, rows: opts.rows ?? 30, images: opts.images ?? false, files: imageFiles, session: "t", pinned: true });
  return reduce(reduce(s0, { type: "docs", ids: ["d0", "d1"] as DocId[] }).state, { type: "loaded", doc: doc("d1", src) }).state;
}
const doc = (id: string, source: string): Doc => ({ id: id as DocId, session: "t", source, baseDir: REPO, createdAt: "" });
const drive = (s: State, events: Event[]) => events.reduce((acc, ev) => reduce(acc, ev).state, s);
const keys = (...ks: (Key | string)[]): Event[] => ks.map((k) => ({ type: "key", key: typeof k === "string" ? { name: "char", ch: k } : k }));
const screenText = (s: State) => frame(s).lines.map((l) => l.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, ""));
function where(s: State, text: string): { x: number; y: number } {
  const lines = screenText(s);
  const y = lines.findIndex((l) => l.includes(text));
  if (y < 0) throw new Error(`"${text}" is not on screen:\n${lines.join("\n")}`);
  return { x: strWidth(lines[y]!.slice(0, lines[y]!.indexOf(text))), y };
}

test("Esc or Ctrl-C while typing a search drops it, and Tab leaves the search box to move focus", () => {
  const typing = drive(shown(), keys("/", "n", "e"));
  expect(typing.mode).toMatchObject({ kind: "search", typing: true });
  expect(drive(typing, keys({ name: "escape" })).mode).toEqual({ kind: "idle" });
  expect(drive(typing, keys({ name: "ctrl-c" })).mode).toEqual({ kind: "idle" });
  const tabbed = drive(typing, keys({ name: "tab" }));
  expect(tabbed.mode).toMatchObject({ kind: "search", typing: false });
  expect(tabbed.focus).not.toBeNull();
});

test("pasting with nothing open fills the focused field, or says to click one", () => {
  const s = shown();
  expect(reduce(s, { type: "paste", text: "48h" }).state.notice).toBe("click a field, then paste");
  const onText = drive(s, keys({ name: "tab" }));
  expect(onText.focus).toBe("intro" as never);
  expect(reduce(onText, { type: "paste", text: "48h" }).state.notice).toBe("click a field, then paste");
  const focused = drive(onText, keys({ name: "tab" }));
  expect(focused.focus).toBe("ttl" as never);
  const pasted = reduce(focused, { type: "paste", text: "48h" }).state;
  expect(pasted.active).toBe("input:ttl" as never);
  expect(pasted.drafts["input:ttl" as never]?.editor.text).toBe("48h");
});

test("a key with no binding changes nothing", () => {
  const s = shown();
  expect(reduce(s, { type: "key", key: { name: "char", ch: "z" } })).toEqual({ state: s, effects: [] });
});

test("the footer's Next button loads the newer doc", () => {
  const s = drive(shown(), [...keys("["), { type: "loaded", doc: doc("d0", `root = Text("old")`) }]);
  const next = where(s, "[Next]");
  expect(reduce(s, { type: "mouse", mouse: { kind: "press", button: "left", ...next } }).effects).toEqual([{ type: "load", id: "d1" as DocId }]);
});

test("hovering a block marks it, and moving onto the footer clears the mark", () => {
  const s = shown();
  const onBlock = drive(s, [{ type: "mouse", mouse: { kind: "move", ...where(s, "hello needle") } }]);
  expect(onBlock.hover).toBe("intro" as never);
  expect(drive(onBlock, [{ type: "mouse", mouse: { kind: "move", ...where(s, "[Next]") } }]).hover).toBeNull();
});

test("a frame places an image only while its rows are on screen", () => {
  const src = `root = Stack([img, notes])
img = Image("examples/assets/pairtty.png", "cap", 20)
notes = List(${JSON.stringify(Array.from({ length: 40 }, (_, i) => `row ${i}`))})`;
  const s = shown(src, { rows: 12, images: { w: 9, h: 18 } });
  expect(frame(s).images.map((im) => im.path)).toEqual([join(REPO, "examples/assets/pairtty.png")]);
  expect(frame(drive(s, keys("G"))).images).toEqual([]);
});
