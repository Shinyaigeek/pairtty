import { expect, test } from "bun:test";
import type { Doc, DocId } from "@pairtty/store/doc/doc.model";
import { summarize } from "../src/history.view.ts";

const doc = (source: string, title?: string): Doc => ({ id: "d" as DocId, session: "t", source, baseDir: "/", createdAt: "2026-01-02T03:04:05.000Z", title });

test("a summary's title is the doc title, else the first string literal, else untitled", () => {
  expect(summarize(doc(`root = Text("hello")`, "Given")).title).toBe("Given");
  expect(summarize(doc(`root = Stack([a])\na = Text("first words")`)).title).toBe("first words");
  expect(summarize(doc(`root = Stack([])`)).title).toBe("untitled");
});

test("a title that spans lines or carries control bytes becomes one plain row", () => {
  expect(summarize(doc(`root = Text("line one\nline two")`)).title).toBe("line one line two");
  expect(summarize(doc(`root = Text("x")`, "\x1b[31mred\x1b[0m\ttab")).title).toBe("[31mred [0m tab");
  expect(summarize(doc(`root = Text("x")`, " \n ")).title).toBe("x");
});
