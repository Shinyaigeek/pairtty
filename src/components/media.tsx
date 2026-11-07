import { defineComponent } from "@openuidev/react-lang";
import { Box, Text } from "ink";
import { closeSync, existsSync, openSync, readSync } from "node:fs";
import { basename, isAbsolute, resolve } from "node:path";
import { z } from "zod";
import { useImagePlacement, useRenderOpts, useWidth, type CellPx } from "../context.tsx";
import { Para } from "../ink/inline.tsx";
import { color } from "../ink/lines.tsx";
import { pairtty } from "../library.ts";
import { strWidth, truncate } from "../text/width.ts";
import { idColor, imageId, MAX_IMAGE_ROWS, placeholderText } from "../viewer/kitty.ts";

/** Pixel size from a PNG's IHDR chunk, or null when the file is not a PNG. */
export function pngSize(path: string): [number, number] | null {
  const fd = openSync(path, "r");
  try {
    const buf = Buffer.alloc(24);
    readSync(fd, buf, 0, 24, 0);
    if (buf.readUInt32BE(0) !== 0x89504e47 || buf.toString("ascii", 12, 16) !== "IHDR") return null;
    return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
  } finally {
    closeSync(fd);
  }
}

/** Cell box for an image: as wide as its pixels allow (capped by width), rows from the aspect ratio. */
export function imageBox(px: [number, number], width: number, cell: CellPx, maxCols?: number): { cols: number; rows: number } {
  const cols = Math.max(1, Math.min(width, maxCols ?? width, Math.ceil(px[0] / cell.w)));
  const rows = Math.max(1, Math.min(MAX_IMAGE_ROWS, Math.round((cols * cell.w * px[1]) / px[0] / cell.h)));
  return { cols: Math.min(cols, Math.ceil((rows * cell.h * px[0]) / px[1] / cell.w)), rows };
}

const resolvePath = (path: string, baseDir: string) => (isAbsolute(path) ? path : resolve(baseDir, path));

function Placeholders({ path, cols, rows }: { path: string; cols: number; rows: number }) {
  const id = imageId(path, cols, rows);
  const ref = useImagePlacement({ id, path, cols, rows });
  return (
    <Box ref={ref} flexDirection="column" width={cols} flexShrink={0}>
      {Array.from({ length: rows }, (_, r) => (
        <Text key={r} color={idColor(id)} wrap="truncate">
          {placeholderText(r, cols)}
        </Text>
      ))}
    </Box>
  );
}

function Fallback({ label }: { label: string }) {
  const width = useWidth();
  if (width < 6) return <Text color={color("muted")}>{truncate(`[img ${label}]`, width)}</Text>;
  const inner = Math.max(1, Math.min(width - 4, Math.max(strWidth(label), 12)));
  const head = truncate("image", inner);
  return (
    <Box flexDirection="column" width={inner + 4}>
      <Text>
        <Text color={color("border")}>┌─</Text>
        <Text color={color("muted")}>{head}</Text>
        <Text color={color("border")}>{"─".repeat(inner - strWidth(head))}─┐</Text>
      </Text>
      <Box borderStyle="single" borderTop={false} borderColor={color("border")} paddingX={1}>
        <Text>{truncate(label, inner)}</Text>
      </Box>
    </Box>
  );
}

export const Image = pairtty(
  defineComponent({
    name: "Image",
    description:
      "PNG image via the kitty graphics protocol (unicode placeholders, so it scrolls with text). Terminals without kitty graphics see a labelled box.",
    props: z.object({
      path: z.string().describe("PNG file path, absolute or relative to the .oui file (or the cwd for stdin)"),
      alt: z.string().optional().describe("caption under the image; also the text fallback"),
      width: z.number().optional().describe("maximum width in cells"),
    }),
    component: function Image({ props }) {
      const width = useWidth();
      const { baseDir, images } = useRenderOpts();
      const path = resolvePath(props.path, baseDir);
      const px = (existsSync(path) && pngSize(path)) || null;
      const caption = props.alt ? <Para text={props.alt} style={{ fg: "muted", italic: true }} /> : null;
      if (images && px) {
        const { cols, rows } = imageBox(px, width, images, props.width);
        return (
          <Box flexDirection="column">
            <Placeholders path={path} cols={cols} rows={rows} />
            {caption}
          </Box>
        );
      }
      return (
        <Box flexDirection="column">
          <Fallback label={px ? `${basename(path)} ${px[0]}×${px[1]}` : basename(path)} />
          {caption}
        </Box>
      );
    },
  }),
  {
    group: "media",
    example: `root = Image("examples/assets/pairtty.png", "pairtty logo", 30)`,
    check(props, { baseDir }) {
      const path = resolvePath(props.path, baseDir);
      if (!existsSync(path)) return `image not found: ${path}`;
      if (!pngSize(path)) return `not a PNG file: ${path} (only PNG is supported)`;
      return undefined;
    },
  },
);
