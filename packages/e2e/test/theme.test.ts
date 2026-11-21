import { expect, test } from "bun:test";
import { example, useSandbox } from "../src/harness.ts";

const box = useSandbox();

// The header title is in the accent colour, and the header bar has its own background.
const LIGHT = { accent: "38;2;41;89;170", bar: "48;2;221;224;234" };
const DARK = { accent: "38;2;122;162;247", bar: "48;2;36;40;59" };

test("PAIRTTY_THEME=light draws with the light palette", async () => {
  const t = box.current;
  t.show({ file: example("code") });
  const v = t.viewer({ env: { PAIRTTY_THEME: "light" } });
  const s = await v.until("renameSync(tmp", undefined, v.styled);
  expect(s).toContain(LIGHT.accent);
  expect(s).toContain(LIGHT.bar);
  expect(s).not.toContain(DARK.accent);
});

test("theme in the config file picks the palette, and PAIRTTY_THEME overrides it", async () => {
  const t = box.current;
  t.file("config.toml", '[viewer]\ntheme = "light"\n');
  t.show({ file: example("code") });
  const light = t.viewer();
  expect(await light.until("renameSync(tmp", undefined, light.styled)).toContain(LIGHT.bar);
  const dark = t.viewer({ env: { PAIRTTY_THEME: "dark" } });
  const s = await dark.until("renameSync(tmp", undefined, dark.styled);
  expect(s).toContain(DARK.bar);
  expect(s).not.toContain(LIGHT.bar);
});

test("an unknown PAIRTTY_THEME stops the viewer with the error before it takes the terminal", async () => {
  const t = box.current;
  t.show({ file: example("code") });
  const v = t.viewer({ env: { PAIRTTY_THEME: "LIGHT" } });
  const s = await v.until(/VIEWER-EXITED 1/);
  expect(s).toContain('pairtty: PAIRTTY_THEME: Invalid option: expected one of "auto"|"dark"|"light"');
  expect(s).not.toContain("renameSync(tmp");
});

test("an unknown theme in the config file stops the viewer with the error", async () => {
  const t = box.current;
  t.file("config.toml", '[viewer]\ntheme = "solarized"\n');
  const v = t.viewer();
  await v.until(/viewer\.theme: .*\n[\s\S]*VIEWER-EXITED 1/);
});
