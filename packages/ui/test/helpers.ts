import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { imageFiles } from "../src/image.repository.ts";
import { renderDoc } from "../src/render/render.view.tsx";
import type { RenderOpts } from "../src/render/render.model.ts";

export const ROOT = join(import.meta.dir, "../../..");
export const EXAMPLES = join(ROOT, "examples");
export const WIDTHS = [40, 80, 160] as const;

export const stripAnsi = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, "");

export function plainRender(src: string, width: number, opts: Partial<RenderOpts> = {}): string {
  return renderDoc(src, width, { baseDir: process.cwd(), files: imageFiles, ...opts })
    .lines.map((l) => stripAnsi(l).replace(/ +$/, ""))
    .join("\n");
}

export const exampleFiles = () =>
  readdirSync(EXAMPLES)
    .filter((f) => f.endsWith(".oui"))
    .sort()
    .map((f) => ({ name: f.replace(/\.oui$/, ""), src: readFileSync(join(EXAMPLES, f), "utf8") }));
