import { check } from "@pairtty/ui/lang/lang.usecase";
import { titleOf } from "@pairtty/ui/lang/lang.model";
import { expandArrived } from "@pairtty/ui/expand.model";
import { newDocId, saveDoc } from "@pairtty/store/doc/doc.repository";
import type { Session } from "@pairtty/store/session/session.model";
import type { Doc } from "@pairtty/store/doc/doc.model";
import type { Config } from "../config/config.model.ts";
import type { Shown, Viewer } from "./show.model.ts";
import { pruneDaily, replacedAs, viewerFor } from "./show.usecase.ts";

// From a write to the frame on screen the viewer takes about 36 ms, 25 of them waiting for docs/ to settle (scripts/stream-bench.ts), so writes closer together than this store docs no viewer draws.
export const STREAM_WRITE_INTERVAL_MS = 50;

type Identity = Pick<Doc, "id" | "createdAt">;
type Open = { identity: Identity; viewer: Viewer };

// A pane this stream opened is reported as opened. Any other answer is from the first chunk, and the user may have opened or closed a viewer since.
const opened = (v: Viewer) => typeof v === "object" && "mux" in v;

function within<T>(p: Promise<T>, ms: number): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve(undefined), Math.max(0, ms));
    p.then((v) => {
      clearTimeout(timer);
      resolve(v);
    }, reject);
  });
}

export async function* endedBy<T>(input: AsyncIterable<T>, stop: Promise<unknown>): AsyncGenerator<T> {
  const chunks = input[Symbol.asyncIterator]();
  const stopped = stop.then(() => null);
  try {
    for (;;) {
      const r = await Promise.race([chunks.next(), stopped]);
      if (!r || r.done) return;
      yield r.value;
    }
  } finally {
    void chunks.return?.();
  }
}

export async function showStream(
  ch: Session,
  input: AsyncIterable<Uint8Array>,
  opts: { baseDir: string; title?: string; replace?: Doc },
  config: Config,
): Promise<Shown> {
  const defines = config.components.defines;
  const fresh = (): Identity => opts.replace ?? { id: newDocId(), createdAt: new Date().toISOString() };
  const doc = ({ id, createdAt }: Identity, source: string, title: string | undefined): Doc => ({
    id,
    createdAt,
    session: ch.name,
    title: opts.title ?? title,
    source,
    baseDir: opts.baseDir,
  });
  const stream: { text: string; open: Open | null; unwritten: boolean; wroteAt: number } = { text: "", open: null, unwritten: false, wroteAt: -Infinity };
  const write = () => {
    const identity = stream.open?.identity ?? fresh();
    saveDoc(ch, { ...doc(identity, expandArrived(stream.text, defines), titleOf(stream.text)), streaming: true });
    stream.open ??= { identity, viewer: viewerFor(ch, config) };
    stream.unwritten = false;
    stream.wroteAt = Date.now();
  };

  const decoder = new TextDecoder();
  const chunks = input[Symbol.asyncIterator]();
  let next = chunks.next();
  try {
    for (;;) {
      const r = stream.unwritten ? await within(next, stream.wroteAt + STREAM_WRITE_INTERVAL_MS - Date.now()) : await next;
      if (r?.done) break;
      if (r) {
        stream.text += decoder.decode(r.value, { stream: true });
        stream.unwritten = true;
      }
      if (Date.now() - stream.wroteAt >= STREAM_WRITE_INTERVAL_MS) write();
      if (r) next = chunks.next();
    }
  } catch (e) {
    // The doc must not stay marked as streaming after its writer is gone.
    if (stream.open) saveDoc(ch, doc(stream.open.identity, stream.text, undefined));
    throw e;
  }
  const text = stream.text + decoder.decode();

  const r = check(text, { baseDir: opts.baseDir, components: config.components });
  // A plain show stores nothing on an error. A stream has already shown its text, so its doc ends as the whole text and the viewer draws it as it draws any stored doc (ADR 0060).
  if (!r.ok) {
    // A doc that was replaced gets its old content back, as a plain `show --replace` of a bad program leaves it.
    if (stream.open) saveDoc(ch, opts.replace ?? doc(stream.open.identity, expandArrived(text, defines), titleOf(text)));
    return r;
  }
  const last = doc(stream.open?.identity ?? fresh(), r.source, r.title);
  saveDoc(ch, last);
  const viewer = stream.open && opened(stream.open.viewer) ? stream.open.viewer : viewerFor(ch, config);
  pruneDaily(ch, config);
  return { ok: true, doc: last, statements: r.statements, warnings: r.warnings, viewer, replaced: replacedAs(ch, last, opts.replace) };
}
