import type { DocId } from "../doc/doc.model.ts";

export type Session = { name: string; dir: string; docs: string; feedback: string; claims: string; cursor: string; meta: string; launches: string };
export type SessionInfo = { name: string; label: string; latest: DocId | null; viewer: boolean };

// Innermost multiplexer first: tmux or zellij can run inside WezTerm or kitty.
export const PANE_VARS = ["HERDR_PANE_ID", "TMUX_PANE", "ZELLIJ_PANE_ID", "WEZTERM_PANE", "KITTY_WINDOW_ID"] as const;
export type PaneVar = (typeof PANE_VARS)[number];

export const validName = (name: string) => /^[\w.-]+$/.test(name) && !/^\.+$/.test(name);

// Prune trusts a directory only when its meta.json has no key outside this list, so keep every key saveDoc has ever written (docs/adr/0024).
const META_KEYS = ["cwd"] as const;
export type Meta = Record<(typeof META_KEYS)[number], string>;

export function isMeta(v: unknown): v is Meta {
  return (
    typeof v === "object" &&
    v !== null &&
    !Array.isArray(v) &&
    Object.keys(v).every((k) => (META_KEYS as readonly string[]).includes(k)) &&
    typeof (v as Meta).cwd === "string"
  );
}
