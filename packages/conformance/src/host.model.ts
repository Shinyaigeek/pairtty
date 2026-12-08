import type { Input } from "@pairtty/viewer/keys.model";

type Cells = { top: number; left: number; bottom: number; right: number };

export type Target = Cells & ({ id: string; kind: "button" } | { id: string; kind: "input"; value: string });

export type HostState = {
  focus: string | null;
  drafts: Readonly<Record<string, string>>;
  targets: readonly Target[];
};

export type HostEvent = Input | { type: "frame"; targets: readonly Target[] };

export type Effect = { kind: "activate"; id: string } | { kind: "commit"; id: string; text: string };

export type Step = { state: HostState; effects: Effect[] };

export const initial: HostState = { focus: null, drafts: {}, targets: [] };

const done = (state: HostState, ...effects: Effect[]): Step => ({ state, effects });

const drawnOrder = (a: Target, b: Target) => a.top - b.top || a.left - b.left;

const without = (drafts: HostState["drafts"], id: string) => Object.fromEntries(Object.entries(drafts).filter(([k]) => k !== id));

function frame(s: HostState, targets: readonly Target[]): HostState {
  const drawn = new Set(targets.map((t) => t.id));
  return {
    focus: s.focus !== null && drawn.has(s.focus) ? s.focus : null,
    drafts: Object.fromEntries(Object.entries(s.drafts).filter(([id]) => drawn.has(id))),
    targets: [...targets].sort(drawnOrder),
  };
}

function moveFocus(s: HostState, by: 1 | -1): HostState {
  const n = s.targets.length;
  if (n === 0) return s;
  const at = s.targets.findIndex((t) => t.id === s.focus);
  const next = at < 0 ? (by === 1 ? 0 : n - 1) : (at + by + n) % n;
  return { ...s, focus: s.targets[next]!.id };
}

function press(s: HostState, x: number, y: number): Step {
  const hit = s.targets.find((t) => y >= t.top && y < t.bottom && x >= t.left && x < t.right);
  if (!hit) return done({ ...s, focus: null });
  const focused = { ...s, focus: hit.id };
  return hit.kind === "button" ? done(focused, { kind: "activate", id: hit.id }) : done(focused);
}

type Field = Extract<Target, { kind: "input" }>;

const edit = (s: HostState, field: Field, change: (draft: string) => string): Step =>
  done({ ...s, drafts: { ...s.drafts, [field.id]: change(s.drafts[field.id] ?? field.value) } });

const dropLastChar = (text: string) => [...text].slice(0, -1).join("");

function fieldKey(s: HostState, field: Field, key: Extract<Input, { type: "key" }>["key"]): Step {
  switch (key.name) {
    case "char":
      return edit(s, field, (d) => d + key.ch);
    case "backspace":
      return edit(s, field, dropLastChar);
    case "ctrl-u":
      return edit(s, field, () => "");
    case "escape":
      return done({ ...s, drafts: without(s.drafts, field.id) });
    case "enter": {
      const text = s.drafts[field.id];
      return text === undefined ? done(s) : done({ ...s, drafts: without(s.drafts, field.id) }, { kind: "commit", id: field.id, text });
    }
    default:
      return done(s);
  }
}

export function step(s: HostState, event: HostEvent): Step {
  if (event.type === "frame") return done(frame(s, event.targets));
  if (event.type === "mouse") return event.mouse.kind === "press" && event.mouse.button === "left" ? press(s, event.mouse.x, event.mouse.y) : done(s);
  const focused = s.targets.find((t) => t.id === s.focus);
  if (event.type === "paste") return focused?.kind === "input" ? edit(s, focused, (d) => d + event.text.replace(/\r?\n/g, " ")) : done(s);
  if (event.key.name === "tab") return done(moveFocus(s, 1));
  if (event.key.name === "backtab") return done(moveFocus(s, -1));
  if (focused?.kind === "input") return fieldKey(s, focused, event.key);
  return focused?.kind === "button" && event.key.name === "enter" ? done(s, { kind: "activate", id: focused.id }) : done(s);
}
