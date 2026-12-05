import { expect, test } from "bun:test";
import { chmodSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { useSandbox } from "../src/harness.ts";

const box = useSandbox();

const THREE = `root = Stack([above, target, below])
above = Text("Above words")
target = Text("Target words")
below = Text("Below words")`;

const lines = (screen: string) => screen.split("\n");
const reversed = (styled: string) => lines(styled).flatMap((l, y) => (/\x1b\[[0-9;]*\b7m/.test(l) ? [y] : []));

test("dragging over text selects it, and the release puts it on the clipboard through OSC 52", async () => {
  const t = box.current;
  t.show({ source: THREE });
  const v = t.viewer({ cols: 80, rows: 20 });
  await v.until("Below words");
  const from = v.locate("Target words");
  const to = v.locate("Below words");
  v.type(`\x1b[<0;${from.x};${from.y}M`);
  v.type(`\x1b[<32;${to.x + 1};${to.y}M`);
  v.type(`\x1b[<0;${to.x + 1};${to.y}m`);
  await v.until("copied 3 lines");
  expect(
    await v.until(
      (b) => b === "Target words\n\nBe",
      undefined,
      () => t.tmux("show-buffer").out,
    ),
  ).toBe("Target words\n\nBe");
  expect(reversed(v.styled())).toEqual([from.y - 1, from.y, to.y - 1]);
});

test("y copies the focused block with the clipboard command PAIRTTY_CLIPBOARD names", async () => {
  const t = box.current;
  const out = join(t.home, "clip.txt");
  const tool = t.file("clip.sh", '#!/bin/sh\ncat > "$CLIP_OUT"\n');
  chmodSync(tool, 0o755);
  t.show({ source: THREE });
  const v = t.viewer({ cols: 80, rows: 20, env: { PAIRTTY_CLIPBOARD: tool, CLIP_OUT: out } });
  await v.until("Below words");
  v.click("Target words");
  await v.until("y copy");
  v.keys("y");
  await v.until("copied 1 line");
  await v.until(
    () => existsSync(out) && readFileSync(out, "utf8") === "Target words",
    undefined,
    () => "",
  );
});

for (const [session, tool, args] of [
  ["an X11 session", "xclip", "-selection clipboard"],
  ["a Wayland session", "wl-copy", ""],
] as const) {
  test(`with no PAIRTTY_CLIPBOARD, a copy in ${session} also goes to ${tool} when it is installed`, async () => {
    const t = box.current;
    const out = join(t.home, "clip.txt");
    const bin = join(t.home, "bin");
    for (const name of ["xclip", "wl-copy"])
      chmodSync(t.file(`bin/${name}`, `#!/bin/sh\nprintf '%s:%s\\n' "${name}" "$*" > "${out}.args"\ncat > "${out}"\n`), 0o755);
    t.show({ source: THREE });
    const env = { PAIRTTY_CLIPBOARD: undefined, WAYLAND_DISPLAY: tool === "wl-copy" ? "wayland-0" : undefined, PATH: `${bin}:${process.env.PATH}` };
    const v = t.viewer({ cols: 80, rows: 20, env });
    await v.until("Below words");
    v.click("Target words");
    await v.until("y copy");
    v.keys("y");
    await v.until("copied 1 line");
    await v.until(
      () => existsSync(out) && readFileSync(out, "utf8") === "Target words",
      undefined,
      () => "",
    );
    expect(readFileSync(`${out}.args`, "utf8")).toBe(`${tool}:${args}\n`);
  });
}
