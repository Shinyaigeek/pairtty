import { Renderer } from "@openuidev/react-lang";
import { renderToString } from "ink";
import { Provide } from "../context.view.tsx";
import type { Collector, Layout, RenderOpts } from "./render.model.ts";
import { library } from "../registry.view.tsx";

export function renderDoc(source: string, width: number, opts: Pick<RenderOpts, "baseDir" | "files"> & Partial<RenderOpts>): Layout {
  const w = Math.max(1, Math.floor(width));
  const collector: Collector = { anchors: [], images: [], regions: [] };
  const errors: string[] = [];
  const full: RenderOpts = { images: false, local: () => undefined, typing: () => false, ...opts };
  const out = renderToString(
    <Provide opts={full} collector={collector} width={w}>
      <Renderer response={source} library={library} onError={(es) => errors.push(...es.map((e) => e.message))} />
    </Provide>,
    { columns: w },
  );
  if (errors.length) throw new Error(errors.join("\n"));
  const anchors = collector.anchors.sort((a, b) => a.start - b.start || b.end - a.end);
  return { lines: out === "" ? [] : out.split("\n"), anchors, images: collector.images, regions: collector.regions };
}
