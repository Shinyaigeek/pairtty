import { expect, test } from "bun:test";
import { renderToString } from "ink";
import { join } from "node:path";
import { z } from "zod";
import { charWidth } from "../src/text/width.model.ts";
import { exampleFiles, ROOT } from "./helpers.ts";

const REACT_LANG = join(ROOT, "node_modules/@openuidev/react-lang/dist");
const program = `root = Stack([a, b])\na = T("ＷＩＤＥ hello")\nb = T("second")`;

async function renderWith(mod: typeof import("@openuidev/react-lang")) {
  const { Box, Text } = await import("ink");
  const Stack = mod.defineComponent({
    name: "Stack",
    description: "s",
    props: z.object({ children: z.array(z.any()) }),
    component: ({ props, renderNode }) => <Box flexDirection="column">{renderNode(props.children)}</Box>,
  });
  const T = mod.defineComponent({ name: "T", description: "t", props: z.object({ text: z.string() }), component: ({ props }) => <Text>{props.text}</Text> });
  const library = mod.createLibrary({ root: "Stack", components: [Stack, T] });
  return renderToString(<mod.Renderer response={program} library={library} />, { columns: 40 });
}

test("@openuidev/react-lang resolves to its React Native build", () => {
  expect(Bun.resolveSync("@openuidev/react-lang", ROOT)).toBe(join(REACT_LANG, "index.native.mjs"));
});

test("react-native, imported from inside react-lang, resolves to the Ink shim", () => {
  expect(Bun.resolveSync("react-native", REACT_LANG)).toBe(join(ROOT, "packages/ui/src/ink/native.tsx"));
});

test("react-lang's Renderer draws statements through the shim", async () => {
  const out = await renderWith(await import("@openuidev/react-lang"));
  expect(out).toBe("ＷＩＤＥ hello\nsecond");
});

test("the web build still wraps output in <div>, which Ink drops (why the seam exists)", async () => {
  const web = await import(join(REACT_LANG, "index.mjs"));
  expect((await Bun.file(join(REACT_LANG, "index.mjs")).text()).includes('jsx("div"')).toBe(true);
  expect((await renderWith(web)).trim()).toBe("");
});

test("Ink measures cells with Bun.stringWidth, through the string-width alias", () => {
  expect(Bun.resolveSync("string-width", join(ROOT, "node_modules/ink/build"))).toBe(join(ROOT, "packages/ui/src/ink/string-width.ts"));
  expect(Bun.resolveSync("string-width", join(ROOT, "node_modules/wrap-ansi"))).toBe(join(ROOT, "packages/ui/src/ink/string-width.ts"));
});

test("the width table and Bun.stringWidth agree on every character the examples and components draw", async () => {
  const sources = [...exampleFiles().map((f) => f.src), await Bun.file(join(ROOT, "packages/ui/test/render.test.ts")).text()];
  for (const f of new Bun.Glob("packages/*/src/**/*.{ts,tsx}").scanSync(ROOT)) sources.push(await Bun.file(join(ROOT, f)).text());
  const chars = new Set([...sources.join("")].filter((c) => c.codePointAt(0)! >= 0x20 && c !== "\u{10EEEE}"));
  const differ = [...chars]
    .filter((c) => charWidth(c) !== Bun.stringWidth(c))
    .map((c) => `${c} U+${c.codePointAt(0)!.toString(16)} ${charWidth(c)}/${Bun.stringWidth(c)}`);
  expect(differ).toEqual([]);
});

test("the shim's View draws nothing when hidden, and its ActivityIndicator draws nothing", async () => {
  const { ActivityIndicator, Text, View } = await import("../src/ink/native.tsx");
  expect(renderToString(<View hidden>{<Text>gone</Text>}</View>)).toBe("");
  expect(renderToString(<View>{<Text>shown</Text>}</View>)).toBe("shown");
  expect(renderToString(<View>{[<ActivityIndicator key="a" />, <Text key="t">after</Text>]}</View>)).toBe("after");
});

test("react-devtools-core resolves to a stub whose connect does nothing", async () => {
  expect(Bun.resolveSync("react-devtools-core", join(ROOT, "node_modules/ink/build"))).toBe(join(ROOT, "packages/ui/src/ink/devtools-stub.ts"));
  const stub = (await import("../src/ink/devtools-stub.ts")).default;
  expect(stub.connectToDevTools()).toBeUndefined();
});
