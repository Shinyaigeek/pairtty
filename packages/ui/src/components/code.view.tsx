import { defineComponent } from "@openuidev/react-lang";
import { z } from "zod";
import { useWidth } from "../context.view.tsx";
import { Lines } from "../ink/lines.view.tsx";
import { pairtty } from "../library.model.ts";
import { drawCode, drawDiff } from "../text/code.model.ts";

export const Code = pairtty(
  defineComponent({
    name: "Code",
    description: "Source code with line numbers and light keyword/string/comment highlighting. Long lines wrap.",
    props: z.object({
      lang: z.string().describe("language: ts, js, py, go, rust, sh, sql, json, or plain"),
      text: z.string().describe("the code; a string literal may span lines"),
      title: z.string().optional().describe("file name or caption"),
      start: z.number().optional().describe("first line number (default 1)"),
    }),
    component: function Code({ props }) {
      return <Lines lines={drawCode(props, useWidth())} />;
    },
  }),
  { group: "code", example: `root = Code("ts", "export function add(a: number, b: number) {\\n  return a + b; // 足し算\\n}", "math.ts")` },
);

export const Diff = pairtty(
  defineComponent({
    name: "Diff",
    description: "Unified diff with added lines green, removed lines red, hunk headers cyan. Long lines wrap.",
    props: z.object({
      text: z.string().describe("unified diff text (git diff output)"),
      title: z.string().optional().describe("caption, e.g. the file name"),
    }),
    component: function Diff({ props }) {
      return <Lines lines={drawDiff(props, useWidth())} />;
    },
  }),
  { group: "code", example: `root = Diff("@@ -1,3 +1,3 @@\\n const a = 1;\\n-const b = 2;\\n+const b = 3;", "src/x.ts")` },
);
