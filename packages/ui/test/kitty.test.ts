import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { imageBase64, imageFiles } from "../src/image.repository.ts";
import { answersQuery, deleteImage, idColor, imageId, MAX_IMAGE_ROWS, placeholderText, QUERY, transmit } from "../src/kitty.model.ts";
import { EXAMPLES, ROOT } from "./helpers.ts";

const PNG = join(EXAMPLES, "assets/pairtty.png");
const apcs = (s: string) => [...s.matchAll(/\x1b_G([^;\x1b]*)(?:;([^\x1b]*))?\x1b\\/g)].map((m) => ({ ctrl: m[1]!, payload: m[2] ?? "" }));

test("transmit sends the image in 4096-byte chunks, the first carrying the placement and each but the last saying more follows", () => {
  const data = "A".repeat(4096) + "B".repeat(904);
  const out = apcs(transmit(7, data, 10, 4));
  expect(out.map((c) => c.ctrl)).toEqual(["a=T,U=1,f=100,t=d,i=7,c=10,r=4,q=2,m=1", "m=0"]);
  expect(out.map((c) => c.payload).join("")).toBe(data);
  expect(apcs(transmit(7, "AAAA", 1, 1)).map((c) => c.ctrl)).toEqual(["a=T,U=1,f=100,t=d,i=7,c=1,r=1,q=2,m=0"]);
});

test("deleteImage removes one image by id, quietly", () => {
  expect(apcs(deleteImage(42))).toEqual([{ ctrl: "a=d,d=I,i=42,q=2", payload: "" }]);
});

test("an image id fits the 24 bits of a colour, is never 0, and differs by path and size", () => {
  const ids = [imageId("a.png", 10, 4), imageId("a.png", 10, 5), imageId("b.png", 10, 4)];
  expect(new Set(ids).size).toBe(3);
  for (const id of ids) {
    expect(id).toBeGreaterThan(0);
    expect(id).toBeLessThan(0x1000000);
    expect(idColor(id)).toMatch(/^#[0-9a-f]{6}$/);
  }
  expect(idColor(0xab)).toBe("#0000ab");
});

test("a placeholder row is one cell per column, the first marked with its row", () => {
  const row = placeholderText(2, 3);
  expect([...row].filter((c) => c === "\u{10EEEE}")).toHaveLength(3);
  const firsts = Array.from({ length: MAX_IMAGE_ROWS }, (_, r) => placeholderText(r, 1));
  expect(new Set(firsts).size).toBe(MAX_IMAGE_ROWS);
});

test("the terminal answers the graphics query only when it supports kitty graphics", () => {
  expect(QUERY.endsWith("\x1b[c")).toBe(true);
  expect(answersQuery("\x1b_Gi=31;OK\x1b\\\x1b[?62c")).toBe(true);
  expect(answersQuery("\x1b[?62c")).toBe(false);
});

test("pngSize reads a PNG's width and height and returns null for any other file", () => {
  expect(imageFiles.pngSize(PNG)).toEqual([320, 160]);
  expect(imageFiles.pngSize(join(ROOT, "README.md"))).toBeNull();
  expect(imageFiles.exists(PNG)).toBe(true);
});

test("imageBase64 is the file's bytes in base64", () => {
  expect(Buffer.from(imageBase64(PNG), "base64").equals(readFileSync(PNG))).toBe(true);
});
