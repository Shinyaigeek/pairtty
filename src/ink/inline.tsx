import { useWidth } from "../context.tsx";
import { inline, wrapSpans } from "../text/inline.ts";
import type { Line, Span } from "../text/span.ts";
import { Lines } from "./lines.tsx";

type Style = Omit<Span, "text">;

/**
 * A wrapped paragraph: **bold**, `code` and _em_ markup, `prefix` spans before the text, and
 * `indent` for continuation lines. Wraps at the width context by cell width, breaking Japanese
 * between any two characters (Ink's own wrapping only breaks at spaces).
 */
export function Para({ text = "", style = {}, prefix = [], indent = [] }: { text?: string; style?: Style; prefix?: Span[]; indent?: Line }) {
  return <Lines lines={wrapSpans([...prefix, ...inline(text, style)], useWidth(), indent)} />;
}
