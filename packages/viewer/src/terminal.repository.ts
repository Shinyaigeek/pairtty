import { answersQuery, QUERY } from "@pairtty/ui/kitty.model";
import type { Theme } from "@pairtty/ui/palette.model";
import type { CellPx } from "@pairtty/ui/render/render.model";
import { BACKGROUND_QUERY, themeFromReply, type ThemeSetting } from "./theme.model.ts";

export const out = (s: string) => process.stdout.write(s);

const DEFAULT_CELL: CellPx = { w: 9, h: 18 };

export type Terminal = { write(s: string): void; listen(onData: (d: string) => void): () => void };

const CLIPBOARD_TOOLS = [["xclip", "-selection", "clipboard"], ["xsel", "--clipboard", "--input"], ["pbcopy"]];

export function clipboardTool(env: Record<string, string | undefined>, which: (bin: string) => string | null): string[] | null {
  if (env.PAIRTTY_CLIPBOARD === "0") return null;
  if (env.PAIRTTY_CLIPBOARD) return env.PAIRTTY_CLIPBOARD.split(" ").filter(Boolean);
  const tools = env.WAYLAND_DISPLAY ? [["wl-copy"], ...CLIPBOARD_TOOLS] : CLIPBOARD_TOOLS;
  return tools.find((t) => which(t[0]!)) ?? null;
}

// OSC 52 reaches the terminal even over ssh; the local tool covers terminals and tmux setups that drop OSC 52.
export function copyToClipboard(text: string) {
  out(`\x1b]52;c;${Buffer.from(text).toString("base64")}\x07`);
  const tool = clipboardTool(process.env, Bun.which);
  if (!tool) return;
  try {
    Bun.spawn(tool, { stdin: new TextEncoder().encode(text), stdout: "ignore", stderr: "ignore" });
  } catch {}
}

export async function askTerminal(
  setting: ThemeSetting,
  env: Record<string, string | undefined>,
  term: Terminal,
): Promise<{ images: CellPx | false; theme: Theme }> {
  const images = env.PAIRTTY_IMAGES !== "0";
  const fixed = setting === "auto" ? null : setting;
  if (!images && fixed) return { images: false, theme: fixed };
  const buf = await new Promise<string>((resolve) => {
    let buf = "";
    let answered = false;
    const finish = () => {
      stop();
      resolve(buf);
    };
    let timer = setTimeout(finish, 400);
    const stop = term.listen((d) => {
      buf += d;
      if (answered || !/\x1b\[\?[\d;]*c/.test(buf)) return;
      answered = true;
      clearTimeout(timer);
      // The cell-size query goes after DA1 in the kitty query, so its answer can trail the DA1 answer.
      if (images) timer = setTimeout(finish, 20);
      else finish();
    });
    term.write((fixed ? "" : BACKGROUND_QUERY) + (images ? QUERY + "\x1b[16t" : "\x1b[c"));
  });
  const theme = fixed ?? themeFromReply(buf) ?? "dark";
  if (!images || (!answersQuery(buf) && env.PAIRTTY_IMAGES !== "1")) return { images: false, theme };
  const m = /\x1b\[6;(\d+);(\d+)t/.exec(buf);
  return { images: m && Number(m[1]) > 0 && Number(m[2]) > 0 ? { w: Number(m[2]), h: Number(m[1]) } : DEFAULT_CELL, theme };
}
