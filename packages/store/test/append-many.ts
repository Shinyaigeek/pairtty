import { appendFeedback } from "../src/feedback/feedback.repository.ts";
import { session } from "../src/session/session.repository.ts";

const [who, count, width] = process.argv.slice(2);
const ch = session("s");
for (let n = 0; n < Number(count); n++)
  appendFeedback(ch, { docId: "d" as never, kind: "ask", text: `${who}:${n}:${"x".repeat(Number(width))}`, at: "2026-11-26T00:00:00Z" });
