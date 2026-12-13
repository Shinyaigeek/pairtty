import type { StatementId } from "@pairtty/store/doc/doc.model";
import type { Vars } from "../action/action.model.ts";

export type CellPx = { w: number; h: number };

export type Anchor = { id: StatementId; kind: string; props: Record<string, unknown>; start: number; end: number; left: number; right: number };
export type Region = { id: StatementId; action: string; start: number; end: number; left: number; right: number };
export type ImagePlacement = { id: number; path: string; line: number; col: number; cols: number; rows: number };

export type ImageFiles = { exists(path: string): boolean; pngSize(path: string): [number, number] | null };

export type RenderOpts = {
  baseDir: string;
  files: ImageFiles;
  images: CellPx | false;
  local: (id: StatementId) => unknown;
  /** The doc's `$` variables as its actions left them; empty draws every one at its declared value. */
  vars: Vars;
  typing: (id: StatementId) => boolean;
  onOverflow?: (line: string, width: number) => void;
};

export type Collector = { anchors: Anchor[]; images: ImagePlacement[]; regions: Region[]; closed: boolean };

export type Layout = { lines: string[]; anchors: Anchor[]; images: ImagePlacement[]; regions: Region[] };

export type Diagnostic = { code: string; statement?: string; message: string };
export type Thrown = { component: string; statement?: string; message: string };

export type Drawn = { layout: Layout; diagnostics: Diagnostic[] };
