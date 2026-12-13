import { Renderer } from "@openuidev/react-lang";
import type { OpenUIError, ParseResult, ValidationError } from "@openuidev/lang-core";
import { renderToString } from "ink";
import { Provide } from "../context.view.tsx";
import { scan } from "../lang/lang.model.ts";
import type { Collector, Diagnostic, Drawn, Layout, RenderOpts, Thrown } from "./render.model.ts";
import { library } from "../registry.view.tsx";

type Opts = Pick<RenderOpts, "baseDir" | "files"> & Partial<RenderOpts>;
type Drawing = { layout: Layout; errors: OpenUIError[]; parsed: ParseResult | null; thrown: Thrown[] };

function draw(source: string, width: number, opts: Opts, streaming: boolean): Drawing {
  const w = Math.max(1, Math.floor(width));
  const collector: Collector = { anchors: [], images: [], regions: [], closed: false };
  const drawing: Omit<Drawing, "layout"> = { errors: [], parsed: null, thrown: [] };
  const full: RenderOpts = { images: false, local: () => undefined, typing: () => false, vars: {}, ...opts };
  const out = renderToString(
    <Provide opts={full} collector={collector} width={w} onThrow={streaming ? (t) => drawing.thrown.push(t) : null}>
      <Renderer
        response={source}
        library={library}
        initialState={full.vars}
        isStreaming={streaming}
        onError={(es) => (drawing.errors = es)}
        onParseResult={(r) => (drawing.parsed = r)}
      />
    </Provide>,
    { columns: w },
  );
  const anchors = collector.anchors.sort((a, b) => a.start - b.start || b.end - a.end);
  return { ...drawing, layout: { lines: out === "" ? [] : out.split("\n"), anchors, images: collector.images, regions: collector.regions } };
}

export function renderDoc(source: string, width: number, opts: Opts): Layout {
  const { layout, errors } = draw(source, width, opts, false);
  if (errors.length) throw new Error(errors.map((e) => e.message).join("\n"));
  return layout;
}

const invalid = (e: ValidationError): Diagnostic => ({
  code: e.code,
  statement: e.statementId,
  message:
    e.code === "unknown-component" ? `unknown component \`${e.component}\`` : e.message.startsWith(e.component) ? e.message : `${e.component}: ${e.message}`,
});

const threw = (t: Thrown): Diagnostic => ({ code: "render-error", statement: t.statement, message: `${t.component} could not be drawn: ${t.message}` });

// A statement has arrived once its line has ended. lang-core closes the one still arriving and validates it as if it were whole, so its errors may be gone with the next chunk.
const arriving = (source: string, parsed: ParseResult): string | undefined =>
  parsed.meta.incomplete || !source.endsWith("\n") ? scan(source).defs.at(-1)?.name : undefined;

// A program whose root has not arrived yet is a stream at its start, not a fault (spec section 2.2). `check` reports a missing root when the stream ends.
const expectedMidStream = (d: Diagnostic) => d.code === "no-root";

export function renderStream(source: string, width: number, opts: Opts): Drawn {
  const { layout, parsed, thrown } = draw(source, width, opts, true);
  const pending = parsed && arriving(source, parsed);
  const settled = (d: Diagnostic) => !expectedMidStream(d) && (!pending || d.statement !== pending);
  return { layout, diagnostics: [...(parsed?.meta.errors ?? []).map(invalid), ...thrown.map(threw)].filter(settled) };
}
