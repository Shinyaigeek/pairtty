import type { DOMElement } from "ink";
import { createContext, useContext, useLayoutEffect, useRef, useSyncExternalStore, type RefObject } from "react";
import type { HostState, Target } from "./host.model.ts";

type Behavior = { kind: "button"; activate(): unknown } | { kind: "input"; value: string; commit(text: string): unknown };

export type Mounted = Behavior & { element: DOMElement };

export type HostPort = {
  getState(): HostState;
  subscribe(listener: () => void): () => void;
  mount(id: string, target: Mounted): () => void;
};

export const HostContext = createContext<HostPort | null>(null);

export function useTarget(id: string, behavior: Behavior): { ref: RefObject<DOMElement | null>; focused: boolean; draft: string | undefined } {
  const host = useContext(HostContext);
  if (!host) throw new Error("a conformance component is drawn through mountHost, which provides the host");
  const ref = useRef<DOMElement>(null);
  useLayoutEffect(() => (ref.current ? host.mount(id, { ...behavior, element: ref.current }) : undefined));
  const state = useSyncExternalStore(host.subscribe, host.getState);
  return { ref, focused: state.focus === id, draft: state.drafts[id] };
}

export function measure(id: string, { element, ...behavior }: Mounted): Target | null {
  const box = element.yogaNode;
  if (!box) return null;
  let top = 0;
  let left = 0;
  for (let n: DOMElement | undefined = element; n; n = n.parentNode) {
    top += n.yogaNode?.getComputedTop() ?? 0;
    left += n.yogaNode?.getComputedLeft() ?? 0;
  }
  const cells = { top, left, bottom: top + box.getComputedHeight(), right: left + box.getComputedWidth() };
  return behavior.kind === "button" ? { id, kind: "button", ...cells } : { id, kind: "input", value: behavior.value, ...cells };
}
