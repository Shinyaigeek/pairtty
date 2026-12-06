import { didYouMean } from "@pairtty/ui/lang/lang.model";

type Argument = { type: "string" | "number"; description: string };
export type InputSchema = { type: "object"; properties: Record<string, Argument>; required?: readonly string[]; additionalProperties: false };

type Value<A extends Argument> = A["type"] extends "number" ? number : string;
type Required<S extends InputSchema> = S extends { required: readonly (infer R)[] } ? R & keyof S["properties"] : never;
export type Arguments<S extends InputSchema> = { [K in Required<S>]: Value<S["properties"][K]> } & {
  [K in Exclude<keyof S["properties"], Required<S>>]?: Value<S["properties"][K]>;
};

const article = (noun: string) => (noun === "null" ? noun : `${/^[aeiou]/.test(noun) ? "an" : "a"} ${noun}`);
const jsonType = (v: unknown) => (v === null ? "null" : Array.isArray(v) ? "array" : typeof v);

export function argumentProblems(tool: string, schema: InputSchema, args: unknown): string | undefined {
  const declared = Object.entries(schema.properties);
  const required = schema.required ?? [];
  const problems: string[] = [];
  if (jsonType(args) !== "object") problems.push(`${tool} takes its arguments as an object, not ${article(jsonType(args))}.`);
  else {
    const given = args as Record<string, unknown>;
    for (const [name, value] of Object.entries(given)) {
      const spec = Object.hasOwn(schema.properties, name) ? schema.properties[name] : undefined;
      if (!spec) problems.push(`${tool} has no argument \`${name}\`${didYouMean(name, Object.keys(schema.properties))}.`);
      else if (typeof value !== spec.type) problems.push(`${tool} argument \`${name}\` must be ${article(spec.type)}, not ${article(jsonType(value))}.`);
    }
    for (const name of required) if (!Object.hasOwn(given, name)) problems.push(`${tool} needs the argument \`${name}\`.`);
  }
  if (!problems.length) return undefined;
  const takes = declared.length
    ? `${tool} takes:\n${declared.map(([name, a]) => `  ${name} (${a.type}${required.includes(name) ? ", required" : ""}): ${a.description}`).join("\n")}`
    : `${tool} takes no arguments.`;
  return `${problems.join("\n")}\nThe call was not run. ${takes}`;
}
