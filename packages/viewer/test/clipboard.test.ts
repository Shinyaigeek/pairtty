import { expect, test } from "bun:test";
import { clipboardTool } from "../src/terminal.repository.ts";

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
