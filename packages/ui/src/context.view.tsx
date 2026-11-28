import { Box, type DOMElement } from "ink";
import { createContext, useContext, useLayoutEffect, useRef, type ReactNode } from "react";
import type { StatementId } from "@pairtty/store/doc/doc.model";

export type CellPx = { w: number; h: number };

export type Anchor = { id: StatementId; kind: string; props: Record<string, unknown>; start: number; end: number; left: number; right: number };
export type Region = { id: StatementId; action: string; start: number; end: number; left: number; right: number };
export type ImagePlacement = { id: number; path: string; line: number; col: number; cols: number; rows: number };

export type RenderOpts = {
  baseDir: string;
  images: CellPx | false;
  local: (id: StatementId) => unknown;
  typing: (id: StatementId) => boolean;
  onOverflow?: (line: string, width: number) => void;
};

export type Collector = { anchors: Anchor[]; images: ImagePlacement[]; regions: Region[] };

const Opts = createContext<RenderOpts>({ baseDir: process.cwd(), images: false, local: () => undefined, typing: () => false });
const Collect = createContext<Collector>({ anchors: [], images: [], regions: [] });
const Width = createContext(80);

export const useRenderOpts = () => useContext(Opts);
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

export function WithWidth({ width, children }: { width: number; children: ReactNode }) {
  return (
    <Box width={width} flexDirection="column" flexShrink={0}>
      <Width.Provider value={width}>{children}</Width.Provider>
    </Box>
  );
}

// Yoga's computed layout is valid only in layout effects.
function origin(el: DOMElement): { top: number; left: number } {
  let top = 0;
  let left = 0;
  for (let n: DOMElement | undefined = el; n; n = n.parentNode) {
    top += n.yogaNode?.getComputedTop() ?? 0;
    left += n.yogaNode?.getComputedLeft() ?? 0;
  }
  return { top, left };
}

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
