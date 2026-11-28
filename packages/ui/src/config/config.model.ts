import type { z } from "zod";
import type { Define } from "../expand.model.ts";
import { issuePath } from "../lang/lang.model.ts";

export type Components = { from: string; enabled: ReadonlySet<string>; defines: ReadonlyMap<string, Define> };

export type ConfigError = { path: string; message: string };

export const configErrors = (issues: z.core.$ZodIssue[], prefix: PropertyKey[] = []): ConfigError[] =>
  issues.flatMap((i) =>
    i.code === "unrecognized_keys"
      ? i.keys.map((k) => ({ path: issuePath([...prefix, ...i.path, k]), message: "unknown key" }))
      : [{ path: issuePath([...prefix, ...i.path]), message: i.message }],
  );
