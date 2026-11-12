import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { renderDoc } from "../src/render.tsx";
import type { RenderOpts } from "../src/context.tsx";

export const ROOT = join(import.meta.dir, "../../..");
export const EXAMPLES = join(ROOT, "examples");
export const WIDTHS = [40, 80, 160] as const;

export const stripAnsi = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, "");

/** Render to plain text the way a golden file stores it: no colour, no trailing spaces. */
export function plainRender(src: string, width: number, opts: Partial<RenderOpts> = {}): string {
  return renderDoc(src, width, opts)
    .lines.map((l) => stripAnsi(l).replace(/ +$/, ""))
    .join("\n");
}

export const exampleFiles = () =>
  readdirSync(EXAMPLES)
    .filter((f) => f.endsWith(".oui"))
    .sort()
    .map((f) => ({ name: f.replace(/\.oui$/, ""), src: readFileSync(join(EXAMPLES, f), "utf8") }));
