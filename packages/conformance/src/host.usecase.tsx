import { inputReader } from "@pairtty/viewer/keys.model";
import { render } from "ink";
import { PassThrough, Writable } from "node:stream";
import { stripVTControlCharacters } from "node:util";
import type { ReactNode } from "react";
import { strWidth } from "@pairtty/ui/text/width.model";
import { initial, step, type Effect, type HostState, type Target } from "./host.model.ts";
import { HostContext, measure, type HostPort, type Mounted } from "./host.view.tsx";

export type Size = { columns: number; rows: number };

// Ink's debug mode writes each committed frame whole, so the last write is the screen.
class Screen extends Writable {
  frame = "";
  readonly columns: number;
  readonly rows: number;
  constructor({ columns, rows }: Size) {
    super({ decodeStrings: false });
    this.columns = columns;
    this.rows = rows;
  }
  override _write(chunk: string, _encoding: BufferEncoding, done: () => void) {
    this.frame = chunk;
    done();
  }
}

// A tool call resolves on a later turn of the event loop. Upstream's runner waits the same five turns.
export async function settle() {
  for (let turn = 0; turn < 5; turn++) await new Promise((resolve) => setTimeout(resolve, 0));
}

export type Host = {
  // Terminal input as the terminal sends it: UTF-8 key bytes and SGR mouse reports. Resolves when what the input started has run.
  feed(bytes: Uint8Array | string): Promise<void>;
  state(): HostState;
  lines(): string[];
  unmount(): void;
};

export function mountHost(tree: ReactNode, size: Size = { columns: 80, rows: 24 }): Host {
  const screen = new Screen(size);
  const mounted = new Map<string, Mounted>();
  const listeners = new Set<() => void>();
  const reader = inputReader();
  const encoder = new TextEncoder();
  let state = initial;

  const port: HostPort = {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    mount(id, target) {
      mounted.set(id, target);
      return () => void (mounted.get(id) === target && mounted.delete(id));
    },
  };
  const lines = () => stripVTControlCharacters(screen.frame).split("\n");
  // Ink lays out past the edges of the stream it is given. A real terminal would wrap or scroll there, and a cell read from the layout would no longer be the cell on screen.
  const onScreen = (targets: Target[]) => {
    const frame = lines();
    const over =
      frame.length > size.rows || frame.some((l) => strWidth(l) > size.columns) || targets.some((t) => t.bottom > size.rows || t.right > size.columns);
    if (over) throw new Error(`the program draws past the ${size.columns}x${size.rows} screen, where the layout's cells are not the terminal's`);
    return targets;
  };
  const drawn = () => step(state, { type: "frame", targets: onScreen([...mounted].flatMap(([id, m]) => measure(id, m) ?? [])) }).state;
  const perform = (effect: Effect) => {
    const target = mounted.get(effect.id);
    if (effect.kind === "activate" && target?.kind === "button") return target.activate();
    if (effect.kind === "commit" && target?.kind === "input") return target.commit(effect.text);
  };

  // The screen is not a TTY and nothing calls useInput, so Ink never reads this stream.
  const ink = render(<HostContext.Provider value={port}>{tree}</HostContext.Provider>, {
    stdout: screen,
    stdin: new PassThrough(),
    debug: true,
    patchConsole: false,
    exitOnCtrlC: false,
  });

  return {
    async feed(bytes) {
      const chunk = typeof bytes === "string" ? encoder.encode(bytes) : bytes;
      // One feed is one whole read, so a lone ESC left over is the Escape key.
      for (const event of [...reader.feed(chunk), ...reader.flush()]) {
        const next = step(drawn(), event);
        state = next.state;
        for (const listener of listeners) listener();
        for (const effect of next.effects) await perform(effect);
      }
    },
    state: drawn,
    lines,
    unmount: () => ink.unmount(),
  };
}
