import type { Theme } from "@pairtty/ui/ink/lines.view";

export const THEME_SETTINGS = ["auto", "dark", "light"] as const;
export type ThemeSetting = (typeof THEME_SETTINGS)[number];

export const BACKGROUND_QUERY = "\x1b]11;?\x07";

export function themeSetting(env: string | undefined, configured: ThemeSetting): { ok: true; theme: ThemeSetting } | { ok: false; error: string } {
  if (!env) return { ok: true, theme: configured };
  const theme = THEME_SETTINGS.find((t) => t === env);
  if (theme) return { ok: true, theme };
  return { ok: false, error: `PAIRTTY_THEME: Invalid option: expected one of ${THEME_SETTINGS.map((t) => `"${t}"`).join("|")}` };
}

const channel = (hex: string) => parseInt(hex, 16) / (16 ** hex.length - 1);
const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const LUMINANCE_WHERE_BLACK_TEXT_CONTRASTS_MORE_THAN_WHITE = 0.179;

export function themeFromReply(reply: string): Theme | null {
  const m = /\x1b\]11;rgb:([0-9a-f]{1,4})\/([0-9a-f]{1,4})\/([0-9a-f]{1,4})(?:\x07|\x1b\\)/i.exec(reply);
  if (!m) return null;
  const [r, g, b] = [m[1]!, m[2]!, m[3]!].map((h) => linear(channel(h)));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! > LUMINANCE_WHERE_BLACK_TEXT_CONTRASTS_MORE_THAN_WHITE ? "light" : "dark";
}
