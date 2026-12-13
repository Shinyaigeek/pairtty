import { Box, type DOMElement } from "ink";
import { Component, createContext, useContext, useLayoutEffect, useRef, type ReactNode } from "react";
import type { StatementId } from "@pairtty/store/doc/doc.model";
import type { Collector, RenderOpts, Thrown } from "./render/render.model.ts";

const Opts = createContext<RenderOpts | null>(null);
const Collect = createContext<Collector>({ anchors: [], images: [], regions: [], closed: false });
const Width = createContext(80);
type Report = (thrown: Thrown) => void;
const Throws = createContext<Report | null>(null);

export function useRenderOpts(): RenderOpts {
  const opts = useContext(Opts);
  if (!opts) throw new Error("a pairtty component is drawn through renderDoc, which provides its render options");
  return opts;
}

export const useWidth = () => useContext(Width);

export function Provide({
  opts,
  collector,
  width,
  onThrow,
  children,
}: {
  opts: RenderOpts;
  collector: Collector;
  width: number;
  onThrow: Report | null;
  children: ReactNode;
}) {
  // renderToString unmounts the tree once it has drawn it, parents first: what the last pass placed is kept.
  useLayoutEffect(
    () => () => {
      collector.closed = true;
    },
    [collector],
  );
  return (
    <Opts.Provider value={opts}>
      <Collect.Provider value={collector}>
        <Throws.Provider value={onThrow}>
          <Width.Provider value={width}>{children}</Width.Provider>
        </Throws.Provider>
      </Collect.Provider>
    </Opts.Provider>
  );
}

type ContainProps = { component: string; statement: string | undefined; report: Report; children: ReactNode };

class Contain extends Component<ContainProps, { threw: boolean }> {
  override state = { threw: false };
  static getDerivedStateFromError = () => ({ threw: true });
  override componentDidCatch(e: Error) {
    this.props.report({ component: this.props.component, statement: this.props.statement, message: e.message });
  }
  override render() {
    return this.state.threw ? null : this.props.children;
  }
}

const Owner = createContext<string | undefined>(undefined);

// react-lang reports no render error while isStreaming is set, so a lenient draw catches the throw itself to name it.
export function Contained({ component, statement, children }: { component: string; statement: string | undefined; children: ReactNode }) {
  const report = useContext(Throws);
  const owner = useContext(Owner);
  if (!report) return children;
  return (
    <Contain component={component} statement={statement ?? owner} report={report}>
      <Owner.Provider value={statement ?? owner}>{children}</Owner.Provider>
    </Contain>
  );
}

export function WithWidth({ width, children }: { width: number; children: ReactNode }) {
  return (
    <Box width={width} flexDirection="column" flexShrink={0}>
      <Width.Provider value={width}>{children}</Width.Provider>
    </Box>
  );
}

type Collected = Omit<Collector, "closed">;

// react-lang draws a program twice, the first time before its $variables hold their values, so what the first pass placed is taken back when the second replaces or drops it.
function useCollect<K extends keyof Collected>(list: K, place: () => Collected[K][number] | null) {
  const c = useContext(Collect);
  useLayoutEffect(() => {
    const item = place();
    if (!item) return;
    const items = c[list] as Collected[K][number][];
    items.push(item);
    return () => {
      if (!c.closed) items.splice(items.indexOf(item), 1);
    };
  });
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
  useCollect("anchors", () => {
    const el = ref.current;
    if (!el?.yogaNode) return null;
    const { top, left } = origin(el);
    const n = el.yogaNode;
    return { id, kind, props, start: top, end: top + n.getComputedHeight(), left, right: left + n.getComputedWidth() };
  });
  return (
    <Box ref={ref} flexDirection="column">
      {children}
    </Box>
  );
}

export function useImagePlacement(place: { id: number; path: string; cols: number; rows: number } | null) {
  const ref = useRef<DOMElement>(null);
  useCollect("images", () => {
    if (!place || !ref.current) return null;
    const { top, left } = origin(ref.current);
    return { ...place, line: top, col: left };
  });
  return ref;
}

export function Hit({ id, action, children }: { id: StatementId | undefined; action: string; children: ReactNode }) {
  const ref = useRef<DOMElement>(null);
  useCollect("regions", () => {
    const el = ref.current;
    if (!id || !el?.yogaNode) return null;
    const { top, left } = origin(el);
    return { id, action, start: top, end: top + el.yogaNode.getComputedHeight(), left, right: left + el.yogaNode.getComputedWidth() };
  });
  return (
    <Box ref={ref} flexDirection="column" flexShrink={0} alignSelf="flex-start">
      {children}
    </Box>
  );
}
