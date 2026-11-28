import { expect, test } from "bun:test";
import { inputReader, parseInput, parseKeys } from "../src/keys.model.ts";

test("escape sequences, control keys and UTF-8 text become key events", () => {
  expect(parseKeys("\x1b[A\x1b[B\x1b[5~\x1b[6~\t\x1b[Z\r\x7f\x1b[3~\n\x1b\r")).toEqual([
    { name: "up" },
    { name: "down" },
    { name: "pageup" },
    { name: "pagedown" },
    { name: "tab" },
    { name: "backtab" },
    { name: "enter" },
    { name: "backspace" },
    { name: "delete" },
    { name: "newline" },
    { name: "newline" },
  ]);
  expect(parseKeys("ＯＫ😀")).toEqual([
    { name: "char", ch: "Ｏ" },
    { name: "char", ch: "Ｋ" },
    { name: "char", ch: "😀" },
  ]);
  expect(parseKeys("\x1b")).toEqual([{ name: "escape" }]);
  expect(parseKeys("\x1b_Gi=31;OK\x1b\\q")).toEqual([{ name: "char", ch: "q" }]);
});

test("SGR mouse reports become 0-based press, drag, release, motion and wheel events", () => {
  expect(parseInput("\x1b[<0;10;5M\x1b[<32;10;6M\x1b[<0;10;5m\x1b[<35;3;4M\x1b[<64;1;1M\x1b[<65;1;1M\x1b[<2;7;8M").events).toEqual([
    { type: "mouse", mouse: { kind: "press", button: "left", x: 9, y: 4 } },
    { type: "mouse", mouse: { kind: "drag", button: "left", x: 9, y: 5 } },
    { type: "mouse", mouse: { kind: "release", x: 9, y: 4 } },
    { type: "mouse", mouse: { kind: "move", x: 2, y: 3 } },
    { type: "mouse", mouse: { kind: "wheel", dy: -1, x: 0, y: 0 } },
    { type: "mouse", mouse: { kind: "wheel", dy: 1, x: 0, y: 0 } },
    { type: "mouse", mouse: { kind: "press", button: "right", x: 6, y: 7 } },
  ]);
});

test("bracketed paste arrives as one paste event, escape bytes inside it are text", () => {
  expect(parseInput("a\x1b[200~line 1\nline\x1b[A 2\x1b[201~b").events).toEqual([
    { type: "key", key: { name: "char", ch: "a" } },
    { type: "paste", text: "line 1\nline\x1b[A 2" },
    { type: "key", key: { name: "char", ch: "b" } },
  ]);
});

test("the reader holds split UTF-8, split mouse reports and split pastes until they complete", () => {
  const r = inputReader();
  const bytes = new TextEncoder().encode("ＯＫ\x1b[<0;12;3M\x1b[200~ＰＡＳＴＥ\x1b[201~");
  const events = [];
  for (const b of bytes) events.push(...r.feed(new Uint8Array([b])));
  expect(events).toEqual([
    { type: "key", key: { name: "char", ch: "Ｏ" } },
    { type: "key", key: { name: "char", ch: "Ｋ" } },
    { type: "mouse", mouse: { kind: "press", button: "left", x: 11, y: 2 } },
    { type: "paste", text: "ＰＡＳＴＥ" },
  ]);
  expect(r.msUntilFlush()).toBeNull();
  expect(r.feed(new TextEncoder().encode("\x1b"))).toEqual([]);
  const esc = r.msUntilFlush()!;
  expect(esc).toBeGreaterThan(0);
  expect(r.flush()).toEqual([{ type: "key", key: { name: "escape" } }]);
  expect(r.feed(new TextEncoder().encode("\x1b[200~half"))).toEqual([]);
  expect(r.msUntilFlush()!).toBeGreaterThan(esc);
  expect(r.flush()).toEqual([{ type: "paste", text: "half" }]);
});

test("a stalled partial paste marker is dropped instead of becoming Escape and keys", () => {
  const r = inputReader();
  r.feed(new TextEncoder().encode("\x1b"));
  const lone = r.msUntilFlush()!;
  r.flush();
  for (const partial of ["\x1b[", "\x1b[20"]) {
    expect(r.feed(new TextEncoder().encode(partial))).toEqual([]);
    expect(r.msUntilFlush()!).toBeGreaterThan(lone);
    expect(r.flush()).toEqual([]);
  }
});
