import { closeSync, existsSync, openSync, readFileSync, readSync } from "node:fs";
import type { ImageFiles } from "./render/render.model.ts";

function pngSize(path: string): [number, number] | null {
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

export const imageFiles: ImageFiles = { exists: existsSync, pngSize };

export const imageBase64 = (path: string) => readFileSync(path).toString("base64");
