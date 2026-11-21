import type { Key } from "@pairtty/ui/library";

/** A mouse report, 0-based cell coordinates. herdr and tmux forward these once the app asks for SGR mouse mode. */
export type Mouse =
  | { kind: "press"; button: "left" | "middle" | "right"; x: number; y: number }
  | { kind: "release"; x: number; y: number }
  | { kind: "drag"; button: "left" | "middle" | "right"; x: number; y: number }
  | { kind: "move"; x: number; y: number }
  | { kind: "wheel"; dy: 1 | -1; x: number; y: number };

export type Input = { type: "key"; key: Key } | { type: "mouse"; mouse: Mouse } | { type: "paste"; text: string };

const SEQ: Record<string, Key> = {
  "\x1b[A": { name: "up" },
  "\x1bOA": { name: "up" },
  "\x1b[B": { name: "down" },
  "\x1bOB": { name: "down" },
  "\x1b[C": { name: "right" },
  "\x1bOC": { name: "right" },
  "\x1b[D": { name: "left" },
  "\x1bOD": { name: "left" },
  "\x1b[5~": { name: "pageup" },
  "\x1b[6~": { name: "pagedown" },
  "\x1b[H": { name: "home" },
  "\x1b[1~": { name: "home" },
  "\x1bOH": { name: "home" },
  "\x1b[F": { name: "end" },
  "\x1b[4~": { name: "end" },
  "\x1bOF": { name: "end" },
  "\x1b[3~": { name: "delete" },
  "\x1b[Z": { name: "backtab" },
};

const CTRL: Record<string, Key> = {
  "\r": { name: "enter" },
  "\n": { name: "newline" },
  "\t": { name: "tab" },
  "\x7f": { name: "backspace" },
  "\b": { name: "backspace" },
  "\x01": { name: "ctrl-a" },
  "\x03": { name: "ctrl-c" },
  "\x05": { name: "ctrl-e" },
  "\x0b": { name: "ctrl-k" },
  "\x15": { name: "ctrl-u" },
  "\x17": { name: "ctrl-w" },
};

const PASTE_START = "\x1b[200~";
const PASTE_END = "\x1b[201~";
const LONE_ESC_TIMEOUT_MS = 30;
const LOST_PASTE_END_TIMEOUT_MS = 1000;

const partialPasteStart = (s: string) => s.length > 1 && PASTE_START.startsWith(s);

const BUTTONS = ["left", "middle", "right"] as const;

function mouse(b: number, x: number, y: number, release: boolean): Mouse {
  const at = { x: x - 1, y: y - 1 };
  if (b & 64) return { kind: "wheel", dy: (b & 1) === 0 ? -1 : 1, ...at };
  if (b & 32) return (b & 3) === 3 ? { kind: "move", ...at } : { kind: "drag", button: BUTTONS[b & 3]!, ...at };
  if (release || (b & 3) === 3) return { kind: "release", ...at };
  return { kind: "press", button: BUTTONS[b & 3]!, ...at };
}

/**
 * Split terminal input into events. `rest` is a trailing escape sequence or bracketed paste that
 * has not fully arrived; feed it back in front of the next chunk. With `final`, nothing is held back:
 * a lone ESC is the Escape key and an unterminated paste is pasted as it stands.
 */
export function parseInput(input: string, final = false): { events: Input[]; rest: string } {
  const events: Input[] = [];
  const key = (k: Key) => events.push({ type: "key", key: k });
  let i = 0;
  while (i < input.length) {
    const c = input[i]!;
    if (c === "\x1b") {
      const tail = input.slice(i);
      if (tail.startsWith(PASTE_START)) {
        const end = tail.indexOf(PASTE_END);
        if (end < 0 && !final) return { events, rest: tail };
        events.push({ type: "paste", text: tail.slice(PASTE_START.length, end < 0 ? undefined : end) });
        i += end < 0 ? tail.length : end + PASTE_END.length;
        continue;
      }
      const m = /^\x1b\[<(\d+);(\d+);(\d+)([Mm])/.exec(tail);
      if (m) {
        events.push({ type: "mouse", mouse: mouse(Number(m[1]), Number(m[2]), Number(m[3]), m[4] === "m") });
        i += m[0].length;
        continue;
      }
      const csi = /^\x1b(\[[0-9;?<]*[ -/]*[@-~]|O[A-Za-z])/.exec(tail);
      if (csi) {
        const k = SEQ[csi[0]];
        if (k) key(k);
        i += csi[0].length;
        continue;
      }
      if (tail[1] === "_" || tail[1] === "P") {
        const end = input.indexOf("\x1b\\", i);
        if (end < 0 && !final) return { events, rest: tail };
        i = end < 0 ? input.length : end + 2;
        continue;
      }
      if (!final && (tail === "\x1b" || /^\x1b(\[[0-9;?<]*[ -/]*|O)$/.test(tail))) return { events, rest: tail };
      if (tail[1] === "\r") {
        key({ name: "newline" });
        i += 2;
        continue;
      }
      key({ name: "escape" });
      i++;
      continue;
    }
    const ctrl = CTRL[c];
    const cp = input.codePointAt(i)!;
    const ch = String.fromCodePoint(cp);
    i += ch.length;
    if (ctrl) key(ctrl);
    else if (c >= " ") key({ name: "char", ch });
  }
  return { events, rest: "" };
}

/** Parse keys from a complete chunk. */
export const parseKeys = (input: string): Key[] => parseInput(input, true).events.flatMap((e) => (e.type === "key" ? [e.key] : []));

/**
 * A stateful reader for raw stdin bytes. Multi-byte UTF-8 (the Mac IME sends Japanese this way) and
 * escape sequences may be split across reads; both are held until they complete. `flush()` gives up
 * waiting, after `waitMs()` of silence: a lone Escape press, or a paste that never ended.
 */
export function inputReader() {
  const decoder = new TextDecoder("utf-8");
  let rest = "";
  return {
    feed(bytes: Uint8Array): Input[] {
      const r = parseInput(rest + decoder.decode(bytes, { stream: true }));
      rest = r.rest;
      return r.events;
    },
    msUntilFlush: () => (rest === "" ? null : rest.startsWith(PASTE_START) || partialPasteStart(rest) ? LOST_PASTE_END_TIMEOUT_MS : LONE_ESC_TIMEOUT_MS),
    flush(): Input[] {
      const events = partialPasteStart(rest) ? [] : parseInput(rest, true).events;
      rest = "";
      return events;
    },
  };
}
