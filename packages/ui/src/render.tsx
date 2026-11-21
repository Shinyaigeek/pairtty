import { Renderer } from "@openuidev/react-lang";
import { renderToString } from "ink";
import { Provide, type Anchor, type Collector, type ImagePlacement, type Region, type RenderOpts } from "./context.tsx";
import { library } from "./registry.tsx";

export type Layout = { lines: string[]; anchors: Anchor[]; images: ImagePlacement[]; regions: Region[] };

/**
 * Render an OpenUI Lang program with react-lang's Renderer into Ink, at `width` cells.
 * Returns the ANSI lines plus where each statement, image and click target landed.
 */
export function renderDoc(source: string, width: number, opts: Partial<RenderOpts> = {}): Layout {
  const w = Math.max(1, Math.floor(width));
  const collector: Collector = { anchors: [], images: [], regions: [] };
  const errors: string[] = [];
  const full: RenderOpts = { baseDir: process.cwd(), images: false, local: () => undefined, typing: () => false, ...opts };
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
