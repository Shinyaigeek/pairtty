import { Box, type DOMElement } from "ink";
import { createContext, useContext, useLayoutEffect, useRef, type ReactNode } from "react";
import type { StatementId } from "@pairtty/store/types";

export type CellPx = { w: number; h: number };

/** A statement's box in the rendered doc: rows [start, end), cells [left, right). */
export type Anchor = { id: StatementId; kind: string; props: Record<string, unknown>; start: number; end: number; left: number; right: number };
/** A clickable area a component reported, in doc rows [start, end) and cells [left, right). */
export type Region = { id: StatementId; action: string; start: number; end: number; left: number; right: number };
export type ImagePlacement = { id: number; path: string; line: number; col: number; cols: number; rows: number };

export type RenderOpts = {
  /** Directory relative Image paths resolve against (the .oui file's dir, or cwd for stdin). */
  baseDir: string;
  /** Cell size in pixels when the terminal shows kitty-graphics images, otherwise false. */
  images: CellPx | false;
  /** Per-statement interactive state held by the viewer (Choice cursor and picks). */
  local: (id: StatementId) => unknown;
  /** Whether the statement's text field is open in the viewer (a Choice's other option, or an Input being typed into). */
  typing: (id: StatementId) => boolean;
  /** Called when a pre-laid-out text line is wider than its box (tests turn this into a failure). */
  onOverflow?: (line: string, width: number) => void;
};

/** Where layout effects report positions. Filled during one renderToString pass. */
export type Collector = { anchors: Anchor[]; images: ImagePlacement[]; regions: Region[] };

const Opts = createContext<RenderOpts>({ baseDir: process.cwd(), images: false, local: () => undefined, typing: () => false });
const Collect = createContext<Collector>({ anchors: [], images: [], regions: [] });
const Width = createContext(80);

export const useRenderOpts = () => useContext(Opts);
/** The cell width this component draws into. Layout components set it for their children. */
export const useWidth = () => useContext(Width);

export function Provide({ opts, collector, width, children }: { opts: RenderOpts; collector: Collector; width: number; children: ReactNode }) {
  return (
    <Opts.Provider value={opts}>
      <Collect.Provider value={collector}>
        <Width.Provider value={width}>{children}</Width.Provider>
      </Collect.Provider>
    </Opts.Provider>
  );
}

/** Children drawn into `width` cells: sets both the Ink box width and the width context. */
export function WithWidth({ width, children }: { width: number; children: ReactNode }) {
  return (
    <Box width={width} flexDirection="column" flexShrink={0}>
      <Width.Provider value={width}>{children}</Width.Provider>
    </Box>
  );
}

/** Absolute row and column of an Ink element, from Yoga's computed layout (valid in layout effects). */
function origin(el: DOMElement): { top: number; left: number } {
  let top = 0;
  let left = 0;
  for (let n: DOMElement | undefined = el; n; n = n.parentNode) {
    top += n.yogaNode?.getComputedTop() ?? 0;
    left += n.yogaNode?.getComputedLeft() ?? 0;
  }
  return { top, left };
}

/** Wraps every statement so the viewer knows which rows it occupies (for Tab focus and comments). */
export function StatementAnchor({ id, kind, props, children }: { id: StatementId; kind: string; props: Record<string, unknown>; children: ReactNode }) {
  const ref = useRef<DOMElement>(null);
  const c = useContext(Collect);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el?.yogaNode) return;
    const { top, left } = origin(el);
    const n = el.yogaNode;
    c.anchors.push({ id, kind, props, start: top, end: top + n.getComputedHeight(), left, right: left + n.getComputedWidth() });
  });
  return (
    <Box ref={ref} flexDirection="column">
      {children}
    </Box>
  );
}

/** Report an image's cell box so the viewer can transmit it before painting the placeholder cells. */
export function useImagePlacement(place: { id: number; path: string; cols: number; rows: number } | null) {
  const ref = useRef<DOMElement>(null);
  const c = useContext(Collect);
  useLayoutEffect(() => {
    if (!place || !ref.current) return;
    const { top, left } = origin(ref.current);
    c.images.push({ ...place, line: top, col: left });
  });
  return ref;
}

/** Children the viewer treats as one click target: a click inside calls the component's `click(props, state, action, typed)`. */
export function Hit({ id, action, children }: { id: StatementId | undefined; action: string; children: ReactNode }) {
  const ref = useRef<DOMElement>(null);
  const c = useContext(Collect);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!id || !el?.yogaNode) return;
    const { top, left } = origin(el);
    c.regions.push({ id, action, start: top, end: top + el.yogaNode.getComputedHeight(), left, right: left + el.yogaNode.getComputedWidth() });
  });
  return (
    <Box ref={ref} flexDirection="column" flexShrink={0} alignSelf="flex-start">
      {children}
    </Box>
  );
}
