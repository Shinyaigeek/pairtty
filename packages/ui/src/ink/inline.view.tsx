import { useWidth } from "../context.view.tsx";
import { inline, wrapSpans } from "../text/inline.model.ts";
import type { Line, Span } from "../text/span.model.ts";
import { Lines } from "./lines.view.tsx";

type Style = Omit<Span, "text">;

// Wraps here by cell width, breaking wide text between any two characters: Ink's own wrapping only breaks at spaces.
export function Para({ text = "", style = {}, prefix = [], indent = [] }: { text?: string; style?: Style; prefix?: Span[]; indent?: Line }) {
  return <Lines lines={wrapSpans([...prefix, ...inline(text, style)], useWidth(), indent)} />;
}
