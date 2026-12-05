import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { crc32, inflateSync } from "node:zlib";
import { examplePng, png } from "../scripts/make-png.ts";

const ROOT = join(import.meta.dir, "..");

function chunks(file: Buffer) {
  const out: { type: string; data: Buffer; crcOk: boolean }[] = [];
  for (let at = 8; at < file.length;) {
    const len = file.readUInt32BE(at);
    const type = file.toString("ascii", at + 4, at + 8);
    const data = file.subarray(at + 8, at + 8 + len);
    out.push({ type, data, crcOk: file.readUInt32BE(at + 8 + len) === crc32(file.subarray(at + 4, at + 8 + len)) });
    at += 12 + len;
  }
  return out;
}

test("png writes an 8-bit RGBA PNG whose chunks check out and whose rows hold the pixels", () => {
  const file = png(2, 2, (x, y) => [x * 100, y * 100, 7, 255]);
  expect(file.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const cs = chunks(file);
  expect(cs.map((c) => [c.type, c.crcOk])).toEqual([
    ["IHDR", true],
    ["IDAT", true],
    ["IEND", true],
  ]);
  const ihdr = cs[0]!.data;
  expect([ihdr.readUInt32BE(0), ihdr.readUInt32BE(4), ihdr[8], ihdr[9]]).toEqual([2, 2, 8, 6]);
  expect([...inflateSync(cs[1]!.data)]).toEqual([0, 0, 0, 7, 255, 100, 0, 7, 255, 0, 0, 100, 7, 255, 100, 100, 7, 255]);
});

test("examples/assets/pairtty.png is what scripts/make-png.ts draws", () => {
  expect(examplePng().equals(readFileSync(join(ROOT, "examples/assets/pairtty.png")))).toBe(true);
});
