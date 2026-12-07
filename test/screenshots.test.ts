import { describe, expect, test } from "bun:test";
import { beside, parse, svg } from "../scripts/screenshots.ts";

const draw = (ansi: string, name = "shot") => svg(parse(ansi), name);
const texts = (out: string) => [...out.matchAll(/<text ([^>]*)>([^<]*)<\/text>/g)].map((m) => ({ attrs: m[1]!, text: m[2]! }));
const rects = (out: string) => [...out.matchAll(/<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)" fill="([^"]+)"/g)].map((m) => m.slice(1));

describe("ANSI capture to SVG", () => {
  test("the picture is 100 columns wide and one line per row, with the shot named for screen readers", () => {
    const out = draw("a\nb\n", "a <b> & c");
    expect(out).toStartWith(
      `<svg xmlns="http://www.w3.org/2000/svg" width="872" height="68" viewBox="0 0 872 68" role="img" aria-label="pairtty view showing a &lt;b&gt; &amp; c">`,
    );
  });

  test("each word is its own text element at its cell, escaped, with its colour and weight", () => {
    const [hi, tag] = texts(draw("\x1b[1;31mhi\x1b[0m <a>"));
    expect(hi).toEqual({ attrs: 'x="16" y="29.5" textLength="16.8" lengthAdjust="spacingAndGlyphs" fill="#f7768e" font-weight="bold"', text: "hi" });
    expect(tag).toEqual({ attrs: 'x="41.2" y="29.5" textLength="25.2" lengthAdjust="spacingAndGlyphs"', text: "&lt;a&gt;" });
  });

  test("dim, italic and underline become SVG attributes, and SGR 22, 23 and 24 turn them off", () => {
    const [on, off] = texts(draw("\x1b[2;3;4mon\x1b[22;23;24m off"));
    expect(on!.attrs).toContain('font-style="italic" text-decoration="underline" opacity="0.6"');
    expect(off!.attrs).not.toMatch(/italic|underline|opacity/);
  });

  test("256-colour, truecolour and bright codes map to their colours", () => {
    const out = draw("\x1b[48;5;196ma\x1b[48;5;244mb\x1b[48;5;21mc\x1b[48;2;1;2;3md\x1b[101me\x1b[49m");
    expect(rects(out).map((r) => r[4])).toEqual(["#ff0000", "#808080", "#0000ff", "#010203", "#f7768e"]);
  });

  test("reverse video swaps the foreground and background", () => {
    const out = draw("\x1b[7mrev\x1b[27m");
    expect(rects(out)).toEqual([["16", "16", "25.2", "18", "#c0caf5"]]);
    expect(texts(out)[0]!.attrs).toContain('fill="#1a1b26"');
  });

  test("a row whose last style has a background is padded to the pane width", () => {
    expect(rects(draw("\x1b[44mx"))).toEqual([["16", "16", "840", "18", "#7aa2f7"]]);
  });

  test("block elements are drawn as rectangles in their foreground colour", () => {
    expect(rects(draw("\x1b[32m█▄▌\x1b[39m"))).toEqual([
      ["16", "16", "8.4", "18", "#9ece6a"],
      ["24.4", "25", "8.4", "9", "#9ece6a"],
      ["32.8", "16", "4.2", "18", "#9ece6a"],
    ]);
  });

  test("box drawing is stroked from the cell centre, rounded corners as curves and heavy lines thicker", () => {
    const paths = [...draw("╭─━").matchAll(/<path d="([^"]+)" stroke="[^"]+" stroke-width="([\d.]+)"/g)].map((m) => [m[1], m[2]]);
    expect(paths).toEqual([
      ["M24.4 25Q20.2 25 20.2 34", "1.2"],
      ["M28.6 25L32.8 25M28.6 25L24.4 25", "1.2"],
      ["M37 25L41.2 25M37 25L32.8 25", "2.4"],
    ]);
  });

  test("a wide character is a text element two cells wide", () => {
    expect(texts(draw("ＷＩ")).map((t) => [t.text, /textLength="([\d.]+)"/.exec(t.attrs)![1]])).toEqual([
      ["Ｗ", "16.8"],
      ["Ｉ", "16.8"],
    ]);
  });

  test("two panes side by side: the left one padded to its width, a border, then the right one, as tall as the taller", () => {
    const out = svg(beside(parse("ab\nc", 4), 4, parse("xy", 6)), "pair", 12, "two panes");
    expect(out).toStartWith(`<svg xmlns="http://www.w3.org/2000/svg" width="132.8" height="68" viewBox="0 0 132.8 68" role="img" aria-label="two panes">`);
    expect(
      texts(out).map((t) => [
        t.text,
        t.attrs
          .match(/x="([\d.]+)" y="([\d.]+)"/)!
          .slice(1)
          .join(","),
      ]),
    ).toEqual([
      ["ab", "16,29.5"],
      ["xy", "66.4,29.5"],
      ["c", "16,47.5"],
    ]);
    expect(out.match(/<path /g)).toHaveLength(2);
  });
});
