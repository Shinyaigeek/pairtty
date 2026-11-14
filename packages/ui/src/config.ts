import { z } from "zod";
import { expandBody, type Define } from "./expand.ts";
import { check, didYouMean, formatErrors, issuePath } from "./lang.ts";
import { COMPONENTS, registry } from "./registry.tsx";

export type { Arg, Define } from "./expand.ts";

/** Which components an agent may call: the built-ins left on, and the user's own. `from` names the config file. */
export type Components = { from: string; enabled: ReadonlySet<string>; defines: ReadonlyMap<string, Define> };

export const DEFAULTS: Components = { from: "the defaults", enabled: new Set(COMPONENTS.map((c) => c.name)), defines: new Map() };

/** A problem in the config file, at a key path such as `components.define[0].name`. */
export type ConfigError = { path: string; message: string };

const arg = z.strictObject({
  name: z.string().regex(/^[a-z_][\w]*$/, "must be a lowercase identifier, like text or severity"),
  type: z.string().min(1),
  description: z.string().optional(),
  optional: z.boolean().default(false),
});

const define = z.strictObject({
  name: z.string().regex(/^[A-Z][A-Za-z0-9]*$/, "must be PascalCase, like Risk"),
  description: z.string().min(1),
  args: z.array(arg).default([]),
  body: z.string().min(1),
  example: z.string().min(1),
});

const schema = z.strictObject({
  only: z.array(z.string()).optional(),
  exclude: z.array(z.string()).optional(),
  define: z.array(define).default([]),
});

/** zod issues as config errors under `prefix`, one per unknown key so each names its own path. */
export const configErrors = (issues: z.core.$ZodIssue[], prefix: PropertyKey[] = []): ConfigError[] =>
  issues.flatMap((i) =>
    i.code === "unrecognized_keys"
      ? i.keys.map((k) => ({ path: issuePath([...prefix, ...i.path, k]), message: "unknown key" }))
      : [{ path: issuePath([...prefix, ...i.path]), message: i.message }],
  );

/** Parse the `[components]` section. `from` is the file it came from; `baseDir` resolves paths in examples. */
export function parseComponents(
  raw: unknown,
  ctx: { from: string; baseDir: string },
): { ok: true; components: Components } | { ok: false; errors: ConfigError[] } {
  const parsed = schema.safeParse(raw ?? {});
  if (!parsed.success) return { ok: false, errors: configErrors(parsed.error.issues, ["components"]) };
  const { only, exclude, define: defs } = parsed.data;
  const errors: ConfigError[] = [];
  for (const [key, names] of [
    ["only", only],
    ["exclude", exclude],
  ] as const)
    names?.forEach((n, i) => {
      if (!registry[n]) errors.push({ path: `components.${key}[${i}]`, message: `unknown component \`${n}\`${didYouMean(n, Object.keys(registry))}` });
    });

  const defines = new Map<string, Define>();
  defs.forEach((d, i) => {
    const at = `components.define[${i}]`;
    if (registry[d.name]) errors.push({ path: `${at}.name`, message: `\`${d.name}\` is a built-in component; pick another name` });
    else if (defines.has(d.name)) errors.push({ path: `${at}.name`, message: `\`${d.name}\` is defined twice` });
    const seen = new Set<string>();
    d.args.forEach((a, j) => {
      if (seen.has(a.name)) errors.push({ path: `${at}.args[${j}].name`, message: `\`${a.name}\` is used twice` });
      seen.add(a.name);
      if (!a.optional && d.args.slice(0, j).some((b) => b.optional))
        errors.push({ path: `${at}.args[${j}]`, message: "a required argument cannot follow an optional one, because arguments are positional" });
    });
    defines.set(d.name, { ...d, body: d.body.replace(/\s*\n\s*/g, " ").trim() });
  });
  if (errors.length) return { ok: false, errors };

  const enabled = new Set(COMPONENTS.map((c) => c.name).filter((n) => (!only || only.includes(n)) && !exclude?.includes(n)));
  const components: Components = { from: ctx.from, enabled, defines };
  for (const [i, d] of defs.entries()) {
    const at = `components.define[${i}]`;
    const cycle = expandBody(defines.get(d.name)!, defines);
    if (cycle.length) {
      errors.push({ path: `${at}.body`, message: cycle.map((e) => e.message).join("; ") });
      continue;
    }
    const r = check(d.example, { baseDir: ctx.baseDir, components });
    if (!r.ok) errors.push({ path: `${at}.example`, message: `the example for ${d.name} does not validate:\n${formatErrors(r.errors)}` });
  }
  return errors.length ? { ok: false, errors } : { ok: true, components };
}
