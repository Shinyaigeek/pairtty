// Writes examples/assets/pairtty.png: a small brush-stroke gradient used by the Image example.
import { deflateSync } from "node:zlib";
import { writeFileSync } from "node:fs";

function png(w: number, h: number, px: (x: number, y: number) => [number, number, number, number]): Buffer {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    for (let x = 0; x < w; x++) raw.set(px(x, y), y * (w * 4 + 1) + 1 + x * 4);
  }
  const chunk = (type: string, data: Buffer) => {
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    out.write(type, 4, "ascii");
    data.copy(out, 8);
    out.writeUInt32BE(Bun.hash.crc32(out.subarray(4, 8 + data.length)) >>> 0, 8 + data.length);
    return out;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const W = 320,
  H = 160;
const img = png(W, H, (x, y) => {
  const u = x / W,
    v = y / H;
  const stroke = Math.abs(v - 0.5 - 0.25 * Math.sin(u * Math.PI * 2)) < 0.12 * (1 - u * 0.7);
  if (stroke) return [20 + 40 * u, 24, 60 + 120 * (1 - u), 255];
  return [245 - 30 * v, 236 - 20 * u, 220, 255].map(Math.round) as [number, number, number, number];
});
writeFileSync(new URL("../examples/assets/pairtty.png", import.meta.url), img);
