import { expect, test } from "bun:test";
import { askTerminal, type Terminal } from "../src/tui.ts";

const WHITE = "\x1b]11;rgb:ffff/ffff/ffff\x07";
const DA1 = "\x1b[?62;22c";

/** A terminal that answers each query with `replies`, each after its delay in ms, and records what it was sent. */
function terminal(replies: [number, string][]): Terminal & { sent: string[] } {
  let listener: ((d: string) => void) | null = null;
  const sent: string[] = [];
  return {
    sent,
    write(s) {
      sent.push(s);
      for (const [ms, r] of replies) setTimeout(() => listener?.(r), ms);
    },
    listen(onData) {
      listener = onData;
      return () => (listener = null);
    },
  };
}

test("auto with images off is done as soon as DA1 answers", async () => {
  const term = terminal([[0, WHITE + DA1]]);
  const start = performance.now();
  const asked = await askTerminal("auto", { PAIRTTY_IMAGES: "0" }, term);
  expect(performance.now() - start).toBeLessThan(15);
  expect(asked).toEqual({ images: false, theme: "light" });
  expect(term.sent).toEqual(["\x1b]11;?\x07\x1b[c"]);
});

test("a fixed theme with images off asks the terminal nothing", async () => {
  const term = terminal([]);
  expect(await askTerminal("light", { PAIRTTY_IMAGES: "0" }, term)).toEqual({ images: false, theme: "light" });
  expect(term.sent).toEqual([]);
});

test("with images on, a cell size that arrives just after DA1 still counts", async () => {
  const term = terminal([
    [0, "\x1b_Gi=31;OK\x1b\\" + DA1],
    [5, "\x1b[6;20;10t"],
  ]);
  expect(await askTerminal("dark", {}, term)).toEqual({ images: { w: 10, h: 20 }, theme: "dark" });
});

test("a terminal that never answers falls back to dark without images", async () => {
  expect(await askTerminal("auto", { PAIRTTY_IMAGES: "0" }, terminal([]))).toEqual({ images: false, theme: "dark" });
});
