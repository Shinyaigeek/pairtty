import { writeFileSync } from "node:fs";
import { saveDoc } from "../src/doc/doc.repository.ts";
import { session } from "../src/session/session.repository.ts";

const [count, width, done] = process.argv.slice(2);
const ch = session("s");
for (let n = 0; n < Number(count); n++)
  saveDoc(ch, {
    id: "d" as never,
    session: "s",
    title: String(n % 2),
    source: String(n % 2).repeat(Number(width)),
    baseDir: "/",
    createdAt: "2026-11-26T00:00:00Z",
  });
writeFileSync(done!, "");
