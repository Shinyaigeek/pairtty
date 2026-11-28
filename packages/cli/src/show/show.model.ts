import type { Doc } from "@pairtty/store/doc/doc.model";
import type { LangError } from "@pairtty/ui/lang/lang.model";
import type { Launch } from "../panes/panes.model.ts";

export type Viewer = "here" | { other: string[] } | "none" | Launch;

export type Replaced = "newest" | "older" | null;

export type Shown =
  | { ok: true; doc: Doc; statements: string[]; warnings: LangError[]; viewer: Viewer; replaced: Replaced }
  | { ok: false; errors: LangError[] };
