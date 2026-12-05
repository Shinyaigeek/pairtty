import { expect, test } from "bun:test";
import { expand, type Define } from "../src/expand.model.ts";

const RISK: Define = {
  name: "Risk",
  description: "A risk.",
  args: [
    { name: "text", type: "string", optional: false },
    { name: "severity", type: '"warn" | "error"', optional: true },
  ],
  body: "Callout(text, severity)",
  example: 'root = Risk("a")',
};
const DEFINES = new Map([[RISK.name, RISK]]);
const src = (s: string) => {
  const r = expand(s, DEFINES);
  if (!r.ok) throw new Error(r.errors.map((e) => `${e.line}: ${e.message}`).join("\n"));
  return r.src;
};

test("with no defines the source is returned as written", () => {
  expect(expand("root = Risk(", new Map())).toEqual({ ok: true, src: "root = Risk(" });
});

test("an escaped quote inside a string argument does not end the string", () => {
  expect(src('root = Risk("say \\"hi\\", then go")')).toBe('root = Callout("say \\"hi\\", then go", null)');
});

test("a call inside a comment is left alone, whether the comment ends the line or the file", () => {
  expect(src('// Risk("x")\nroot = Risk("a") # Risk("y")')).toBe('// Risk("x")\nroot = Callout("a", null) # Risk("y")');
});

test("a comma or bracket inside a comment between arguments does not split them", () => {
  expect(src('root = Risk("a", // why, (really)\n  "error")')).toBe('root = Callout("a", // why, (really)\n  "error")');
});
