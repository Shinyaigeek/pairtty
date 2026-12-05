import { expect, spyOn, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { clipboardTool, copyToClipboard } from "../src/terminal.repository.ts";

const installed =
  (...bins: string[]) =>
  (bin: string) =>
    bins.includes(bin) ? `/usr/bin/${bin}` : null;

test("PAIRTTY_CLIPBOARD names the clipboard command, and 0 turns it off", () => {
  expect(clipboardTool({ PAIRTTY_CLIPBOARD: "0" }, installed("xclip"))).toBeNull();
  expect(clipboardTool({ PAIRTTY_CLIPBOARD: "my-copy --in  x" }, installed())).toEqual(["my-copy", "--in", "x"]);
});

test("without PAIRTTY_CLIPBOARD the first installed tool wins, wl-copy only under Wayland", () => {
  expect(clipboardTool({}, installed("wl-copy", "xsel", "pbcopy"))).toEqual(["xsel", "--clipboard", "--input"]);
  expect(clipboardTool({ WAYLAND_DISPLAY: "wayland-0" }, installed("wl-copy", "xclip"))).toEqual(["wl-copy"]);
  expect(clipboardTool({}, installed("pbcopy"))).toEqual(["pbcopy"]);
  expect(clipboardTool({}, installed())).toBeNull();
});

async function copied(tool: string, text: string): Promise<string[]> {
  const saved = process.env.PAIRTTY_CLIPBOARD;
  process.env.PAIRTTY_CLIPBOARD = tool;
  const written: string[] = [];
  const write = spyOn(process.stdout, "write").mockImplementation((s) => (written.push(String(s)), true));
  try {
    copyToClipboard(text);
  } finally {
    write.mockRestore();
    if (saved === undefined) delete process.env.PAIRTTY_CLIPBOARD;
    else process.env.PAIRTTY_CLIPBOARD = saved;
  }
  return written;
}

test("a copy goes to the terminal as OSC 52 and to the clipboard command's stdin", async () => {
  const dir = mkdtempSync(join(tmpdir(), "pairtty-clip-"));
  const sink = join(dir, "clip");
  try {
    expect(await copied(`tee ${sink}`, "ＡＢ\nc")).toEqual([`\x1b]52;c;${Buffer.from("ＡＢ\nc").toString("base64")}\x07`]);
    for (let i = 0; i < 400 && !(existsSync(sink) && readFileSync(sink, "utf8") === "ＡＢ\nc"); i++) await Bun.sleep(5);
    expect(readFileSync(sink, "utf8")).toBe("ＡＢ\nc");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a copy with the command off, or a command that does not exist, still reaches the terminal", async () => {
  const osc = `\x1b]52;c;${Buffer.from("x").toString("base64")}\x07`;
  expect(await copied("0", "x")).toEqual([osc]);
  expect(await copied("/nonexistent/pairtty-copy", "x")).toEqual([osc]);
});
