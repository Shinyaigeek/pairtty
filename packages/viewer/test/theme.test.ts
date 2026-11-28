import { expect, test } from "bun:test";
import { themeFromReply, themeSetting } from "../src/theme.model.ts";

test.each([
  ["\x1b]11;rgb:ffff/ffff/ffff\x07", "light"],
  ["\x1b]11;rgb:0000/0000/0000\x07", "dark"],
  ["\x1b]11;rgb:fdfd/f6f6/e3e3\x1b\\", "light"],
  ["\x1b]11;rgb:1a1a/1b1b/2626\x1b\\", "dark"],
  ["\x1b]11;rgb:ee/ee/ee\x07", "light"],
  ["\x1b]11;rgb:7f7f/7f7f/7f7f\x07", "light"],
  ["\x1b]11;rgb:5c5c/5c5c/5c5c\x07", "dark"],
  ["\x1b_Gi=31;OK\x1b\\\x1b]11;rgb:FFFF/FFFF/FFFF\x07\x1b[6;18;9t\x1b[?62;22c", "light"],
])("the OSC 11 reply %j is a %s background", (reply, theme) => {
  expect(themeFromReply(reply)).toBe(theme as "dark" | "light");
});

test.each([
  ["no reply, only DA1", "\x1b[?1;2c"],
  ["a reply cut before its terminator", "\x1b]11;rgb:ffff/ffff/ffff"],
  ["a colour name instead of rgb:", "\x1b]11;white\x07"],
  ["a channel that is not hex", "\x1b]11;rgb:ffff/zzzz/ffff\x07"],
  ["a channel with five digits", "\x1b]11;rgb:fffff/ffff/ffff\x07"],
  ["an empty buffer", ""],
])("%s has no theme, so the viewer falls back to dark", (_, reply) => {
  expect(themeFromReply(reply)).toBeNull();
});

test("PAIRTTY_THEME wins over the config file, and empty counts as unset", () => {
  expect(themeSetting("light", "dark")).toEqual({ ok: true, theme: "light" });
  expect(themeSetting("auto", "light")).toEqual({ ok: true, theme: "auto" });
  expect(themeSetting(undefined, "light")).toEqual({ ok: true, theme: "light" });
  expect(themeSetting("", "light")).toEqual({ ok: true, theme: "light" });
});

test.each(["bogus", "LIGHT", "ligth"])("PAIRTTY_THEME=%s is an error in the config file's shape", (env) => {
  expect(themeSetting(env, "dark")).toEqual({ ok: false, error: 'PAIRTTY_THEME: Invalid option: expected one of "auto"|"dark"|"light"' });
});
