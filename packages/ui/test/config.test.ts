import { expect, test } from "bun:test";
import { parseComponents } from "../src/config/config.usecase.ts";
import type { Components, ConfigError } from "../src/config/config.model.ts";
import { guide } from "../src/guide.view.ts";
import { check } from "../src/lang/lang.usecase.ts";
import { formatErrors } from "../src/lang/lang.model.ts";
import { ROOT } from "./helpers.ts";

const FROM = "/home/u/.config/pairtty/config.toml";

const RISK = {
  name: "Risk",
  description: "A risk the user should weigh, with how bad it is.",
  args: [
    { name: "text", type: "string", description: "what can go wrong" },
    { name: "severity", type: '"warn" | "error"', optional: true },
  ],
  body: "Callout(text, severity)",
  example: 'root = Risk("The migration locks the users table", "error")',
};

function components(raw: object): Components {
  const r = parseComponents(raw, { from: FROM, baseDir: ROOT });
  if (!r.ok) throw new Error(r.errors.map((e) => `${e.path}: ${e.message}`).join("\n"));
  return r.components;
}

function configErrors(raw: object): ConfigError[] {
  const r = parseComponents(raw, { from: FROM, baseDir: ROOT });
  if (r.ok) throw new Error("expected config errors");
  return r.errors;
}

const ok = (src: string, c: Components) => {
  const r = check(src, { baseDir: ROOT, components: c });
  if (!r.ok) throw new Error(formatErrors(r.errors));
  return r;
};
const errs = (src: string, c: Components) => {
  const r = check(src, { baseDir: ROOT, components: c });
  if (r.ok) throw new Error("expected errors");
  return formatErrors(r.errors);
};

test("a custom component expands to its body, and a missing optional argument becomes null", () => {
  const c = components({ define: [RISK] });
  expect(ok(`root = Risk("locks the table", "error")`, c).source).toBe(`root = Callout("locks the table", "error")`);
  expect(ok(`root = Risk("locks the table")`, c).source).toBe(`root = Callout("locks the table", null)`);
});

test("a define may call another define, and calls nest inside arguments", () => {
  const c = components({
    define: [
      RISK,
      {
        name: "Risks",
        description: "A titled stack of risks.",
        args: [{ name: "items", type: "Component[]" }],
        body: 'Card(items,\n  "Risks")',
        example: 'root = Risks([Risk("a")])',
      },
    ],
  });
  expect(ok(`root = Risks([Risk("a"), Risk("b", "warn")])`, c).source).toBe(`root = Card([Callout("a", null), Callout("b", "warn")], "Risks")`);
});

test("an argument name inside a string in the body is left alone, and commas and brackets inside an argument's string stay in it", () => {
  const c = components({ define: [{ ...RISK, body: 'Callout(text, severity, "severity")' }] });
  expect(ok(`root = Risk("a, (b", "warn")`, c).source).toBe(`root = Callout("a, (b", "warn", "severity")`);
});

test("too many or too few arguments are errors on the calling statement's line", () => {
  const c = components({ define: [RISK] });
  expect(errs(`root = Stack([a, b])\na = Text("fine")\nb = Risk("x", "warn", "extra")`, c)).toBe("3: Risk takes 2 arg(s), got 3");
  expect(errs(`root = Stack([a, b])\na = Text("fine")\nb = Card([\n  Risk()\n])`, c)).toBe("3: Risk: missing required argument `text`");
});

test("a define that calls itself through another is a config error, not a hang", () => {
  const loop = (name: string, calls: string) => ({ name, description: "loops", args: [], body: `${calls}()`, example: `root = Text("x")` });
  const errors = configErrors({ define: [loop("Ping", "Pong"), loop("Pong", "Ping")] });
  expect(errors[0]).toEqual({ path: "components.define[0].body", message: "`Ping` calls itself (Ping -> Pong -> Ping)" });
});

test("a define whose body leaves a string open fails on its example", () => {
  const open = { ...RISK, name: "Open", body: 'Callout("oops', example: 'root = Open("a")' };
  expect(configErrors({ define: [open] })).toEqual([
    { path: "components.define[0].example", message: "the example for Open does not validate:\n1: incomplete program (unclosed bracket or string)" },
  ]);
});

test("a turned-off built-in is rejected where the agent calls it, naming the config file", () => {
  const c = components({ exclude: ["Image"] });
  expect(errs(`root = Stack([a, pic])\na = Text("x")\npic = Image("examples/assets/pairtty.png")`, c)).toBe(
    `3: \`Image\` is turned off in ${FROM}; run \`pairtty guide\` for the list`,
  );
  const only = components({ only: ["Stack", "Text"] });
  expect(errs(`root = Stack([Heading("x")])`, only)).toContain("1: `Heading` is turned off");
  expect(ok(`root = Stack([Text("x")])`, only).ok).toBe(true);
});

test("a define's body may use a built-in the agent cannot call directly", () => {
  const c = components({ exclude: ["Callout"], define: [RISK] });
  expect(ok(`root = Risk("x", "warn")`, c).source).toBe(`root = Callout("x", "warn")`);
  expect(errs(`root = Callout("x", "warn")`, c)).toContain("`Callout` is turned off");
});

test("did-you-mean offers custom components and leaves turned-off ones out", () => {
  const c = components({ exclude: ["Text"], define: [RISK] });
  expect(errs(`root = Rsik("x")`, c)).toContain("unknown component `Rsik` (did you mean Risk?)");
  expect(errs(`root = Txet("x")`, c)).not.toContain("did you mean Text");
});

test("lines after a multi-line argument used twice in a body stay those of the source as written", () => {
  const c = components({
    define: [
      { name: "Twice", description: "says it twice", args: [{ name: "s", type: "string" }], body: "Stack([Text(s), Text(s)])", example: 'root = Twice("x")' },
    ],
  });
  const src = `root = Stack([a, b])\na = Twice("one\ntwo\nthree")\nb = Txet("x")`;
  expect(errs(src, c)).toBe("5: unknown component `Txet` (did you mean Text?); run `pairtty guide` for the list");
  const warned = ok(`root = Stack([a])\na = Twice("one\ntwo")\nstray = Text("z")`, c);
  expect(warned.warnings).toEqual([{ line: 4, message: "`stray` is defined but not reachable from root" }]);
});

test("the guide lists only the enabled built-ins, then the custom components", () => {
  const g = guide(components({ exclude: ["Image", "Heading"], define: [RISK] }));
  expect(g).not.toContain("  Image(");
  expect(g).not.toContain("  Heading(");
  expect(g).not.toContain('head = Heading("Deploy plan")');
  expect(g).toContain("  Text(");
  expect(g).toContain(
    [
      "### Custom",
      "  Risk(text, severity?)",
      "    A risk the user should weigh, with how bad it is.",
      "    text: string. what can go wrong",
      '    severity?: "warn" | "error".',
      "    example:",
      '      root = Risk("The migration locks the users table", "error")',
    ].join("\n"),
  );
});

test("config errors name the key path", () => {
  expect(configErrors({ exclude: ["Imgae"] })).toEqual([{ path: "components.exclude[0]", message: "unknown component `Imgae` (did you mean Image?)" }]);
  expect(configErrors({ hide: ["Image"] })).toEqual([{ path: "components.hide", message: "unknown key" }]);
  expect(configErrors({ define: [{ ...RISK, name: "risk" }] })[0]!.path).toBe("components.define[0].name");
  expect(configErrors({ define: [{ ...RISK, name: "Text" }] })[0]).toEqual({
    path: "components.define[0].name",
    message: "`Text` is a built-in component; pick another name",
  });
  expect(
    configErrors({
      define: [
        {
          ...RISK,
          args: [
            { name: "a", type: "string", optional: true },
            { name: "b", type: "string" },
          ],
        },
      ],
    })[0]!.path,
  ).toBe("components.define[0].args[1]");
});

test("a define whose example does not validate is a config error naming the define", () => {
  const [e] = configErrors({ define: [{ ...RISK, example: `root = Risk("x", "fatal")` }] });
  expect(e!.path).toBe("components.define[0].example");
  expect(e!.message).toContain("the example for Risk does not validate");
  expect(e!.message).toContain('expects one of ["info", "warn", "error", "success"]');
});
