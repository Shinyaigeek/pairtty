import { isReactiveSchema } from "@openuidev/lang-core";
import { action } from "@openuidev/react-lang";
import type { z } from "zod";
import type { Components } from "./config/config.model.ts";
import type { Define } from "./expand.model.ts";
import { COMPONENTS } from "./registry.view.tsx";

type Def = { type: string; [k: string]: any };
const def = (s: z.ZodType): Def => (s as unknown as { _zod: { def: Def } })._zod.def;

export function typeOf(s: z.ZodType): string {
  if (isReactiveSchema(s)) return `$variable (${typeOf(def(s).innerType ?? s)})`;
  if (s === action()) return "Action([@Set(...), @Reset(...), @ToAssistant(...), @OpenUrl(...)])";
  const d = def(s);
  switch (d.type) {
    case "string":
      return "string";
    case "number":
      return "number";
    case "boolean":
      return "true | false";
    case "enum":
      return Object.values(d.entries as Record<string, string>)
        .map((v) => JSON.stringify(v))
        .join(" | ");
    case "optional":
    case "default":
      return typeOf(d.innerType);
    case "array": {
      const kind = def(d.element).type;
      const el = kind === "any" ? "Component" : typeOf(d.element);
      return kind === "union" || kind === "enum" ? `(${el})[]` : `${el}[]`;
    }
    case "tuple":
      return `[${(d.items as z.ZodType[]).map((x) => (def(x).type === "optional" ? `${typeOf(x)}?` : typeOf(x))).join(", ")}]`;
    case "union":
      return (d.options as z.ZodType[]).map(typeOf).join(" | ");
    case "any":
      return "Component";
    default:
      return d.type;
  }
}

const indent = (text: string, pad: string) =>
  text
    .split("\n")
    .map((l) => pad + l)
    .join("\n");

const entry = (name: string, description: string, args: { name: string; optional: boolean; type: string; description?: string }[], example: string) => {
  const arg = (a: { name: string; optional: boolean }) => (a.optional ? `${a.name}?` : a.name);
  const lines = args.map((a) => `    ${arg(a)}: ${a.type}. ${a.description ?? ""}`.trimEnd());
  return [`  ${name}(${args.map(arg).join(", ")})`, `    ${description}`, ...lines, "    example:", indent(example, "      ")].join("\n");
};

const builtIn = (c: (typeof COMPONENTS)[number]) => {
  const shape = (c.props as z.ZodObject).shape as Record<string, z.ZodType>;
  const args = Object.entries(shape).map(([name, s]) => ({ name, optional: def(s).type === "optional", type: typeOf(s), description: s.description }));
  return entry(c.name, c.description ?? "", args, c.example);
};

const custom = (d: Define) => entry(d.name, d.description, d.args, d.example);

const SYNTAX_EXAMPLE = ["Stack", "Heading", "Steps", "Choice"];

export function guide(components?: Components): string {
  const on = (name: string) => !components || components.enabled.has(name);
  const groups = new Map<string, string[]>();
  for (const c of COMPONENTS.filter((c) => on(c.name))) groups.set(c.group, [...(groups.get(c.group) ?? []), builtIn(c)]);
  if (components?.defines.size) groups.set("Custom", [...components.defines.values()].map(custom));
  const example = SYNTAX_EXAMPLE.every(on)
    ? `
Example:
  title = "Deploy plan"
  root = Stack([head, steps, pick])
  head = Heading("Deploy plan")
  steps = Steps([["Build", "done"], ["Migrate", "doing", "2 of 5 tables"], ["Switch traffic", "todo"]])
  pick = Choice("Roll out now?", ["Yes", "Wait for review"])
`
    : "";
  return `# pairtty: OpenUI Lang for the terminal

Write an OpenUI Lang program. pairtty validates it and draws it in a terminal pane the user opened with \`pairtty view\`.

Syntax:
- One statement per line: \`name = Expression\`. \`root = Component(...)\` is the entry point.
- Statement names are block ids. The user clicks (or Tabs to) a statement to comment on it, and Choice and
  Input answers come back with the statement name, so name statements after what they hold (\`plan\`, \`risks\`, \`pick_db\`).
- Every statement other than root must be reachable from root. An optional \`title = "..."\` names the document.
- Values: "strings", numbers, true/false, null, [lists], statement names, and Component(...) calls. A one-line
  string follows JSON escapes: \\n is a line break and \\\\* a literal star. A string that spans lines is taken
  as written: real line breaks and \\* for a literal star.
- A value may also be an expression: + - * / %, comparisons, && and ||, \`cond ? a : b\`, \`name.field\`, {key: value}
  objects, $state variables and @ built-ins such as @Count, @Filter and @Each. pairtty checks the argument as the
  value it has when the doc is first drawn.
- Choice and Input may bind a $variable (\`value\`) and run an \`action\` on Send. The variable takes the answer,
  @Set and @Reset change state, and the doc redraws. Only @ToAssistant("message", context) reaches you, as the
  answer's feedback with \`message\`, \`context\` and \`state\`; a plan without it, such as \`Action([])\`, sends you
  nothing. Tabs the user switches: \`tab = Choice("Show:", ["plan", "risks"], null, null, $tab, Action([]))\` and
  \`body = $tab == "risks" ? risks : plan\`. Such a Choice with no other option acts on
  each pick and draws no Send. @OpenUrl is shown, not opened. pairtty calls no tools: a Query keeps
  its defaults and @Run stops the plan.
- Arguments are positional, in the order listed below. There are no named arguments: write
  \`Callout("Deploy done", "success")\`, not \`Callout("Deploy done", kind: "success")\`. Use null to skip an
  optional argument, and leave trailing optional arguments out.
- There are no """triple-quoted""" strings. \`//\` starts a comment.
- Inline markup in text: **bold**, \`code\`, _em_. A backslash before \`*\`, \`_\`, \`\` \` \`\` or a backslash writes the character itself. Wide text (CJK, fullwidth letters, emoji) is measured as 2 cells.
${example}
Errors come back as \`line: message\`, with the line of the statement at fault. Fix those statements and render again.

## Components
${[...groups].map(([g, entries]) => `\n### ${g}\n${entries.join("\n\n")}`).join("\n")}
`;
}
