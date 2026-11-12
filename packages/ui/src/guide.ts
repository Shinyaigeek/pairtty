import type { z } from "zod";
import { COMPONENTS } from "./registry.tsx";

type Def = { type: string; [k: string]: any };
const def = (s: z.ZodType): Def => (s as unknown as { _zod: { def: Def } })._zod.def;

/** The type of one argument as the guide writes it: `string`, `[label, value][]`, `"TD" | "LR"`. */
export function typeOf(s: z.ZodType): string {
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

/** The agent guide, generated from the zod schemas, descriptions and examples of every component. */
export function guide(): string {
  const groups = new Map<string, string[]>();
  for (const c of COMPONENTS) {
    const shape = (c.props as z.ZodObject).shape as Record<string, z.ZodType>;
    const optional = (s: z.ZodType) => def(s).type === "optional";
    const sig = Object.entries(shape)
      .map(([k, s]) => (optional(s) ? `${k}?` : k))
      .join(", ");
    const args = Object.entries(shape)
      .map(([k, s]) => `    ${optional(s) ? `${k}?` : k}: ${typeOf(s)}. ${s.description ?? ""}`.trimEnd())
      .join("\n");
    const entry = `  ${c.name}(${sig})\n    ${c.description}\n${args}\n    example:\n${indent(c.example, "      ")}`;
    groups.set(c.group, [...(groups.get(c.group) ?? []), entry]);
  }
  return `# pairtty: OpenUI Lang for the terminal

Write an OpenUI Lang program. pairtty validates it and draws it in a terminal pane the user opened with \`pairtty view\`.

Syntax:
- One statement per line: \`name = Expression\`. \`root = Component(...)\` is the entry point.
- Statement names are block ids. The user clicks (or Tabs to) a statement to comment on it, and Choice and
  Input answers come back with the statement name, so name statements after what they hold (\`plan\`, \`risks\`, \`pick_db\`).
- Every statement other than root must be reachable from root. An optional \`title = "..."\` names the document.
- Values: "strings" (\\n escapes; a string may also span lines), numbers, true/false, null, [lists], statement
  names, and Component(...) calls.
- Arguments are positional, in the order listed below. There are no named arguments: write
  \`Callout("Deploy done", "success")\`, not \`Callout("Deploy done", kind: "success")\`. Use null to skip an
  optional argument, and leave trailing optional arguments out.
- There are no """triple-quoted""" strings. \`//\` starts a comment.
- Inline markup in text: **bold**, \`code\`, _em_. Japanese and other wide text is measured as 2 cells.

Example:
  title = "Deploy plan"
  root = Stack([head, steps, pick])
  head = Heading("Deploy plan")
  steps = Steps([["Build", "done"], ["Migrate", "doing", "2 of 5 tables"], ["Switch traffic", "todo"]])
  pick = Choice("Roll out now?", ["Yes", "Wait for review"])

Errors come back as \`line: message\`, with the line of the statement at fault. Fix those statements and render again.

## Components
${[...groups].map(([g, entries]) => `\n### ${g}\n${entries.join("\n\n")}`).join("\n")}
`;
}
