import { expect, test } from "bun:test";
import { Renderer, type ActionEvent } from "@openuidev/react-lang";
import { sliceCells } from "@pairtty/ui/text/width.model";
import { fixtureLibrary } from "../src/components.view.tsx";
import { loadFixtures } from "../src/fixtures.repository.ts";
import type { Target } from "../src/host.model.ts";
import { mountHost, settle, type Host } from "../src/host.usecase.tsx";
import { CLEAR_DRAFT, ENTER, leftClick, paste, TAB } from "../src/input.model.ts";

const fixtures = loadFixtures();
const library = fixtureLibrary(JSON.parse(fixtures.library));
const fixture = (id: string) => fixtures.cases.find((c) => c.id === id)!.files["input.oui"]!;

async function withHost(program: string, run: (host: Host, messages: string[]) => Promise<void>) {
  const messages: string[] = [];
  const host = mountHost(
    <Renderer response={program} library={library} isStreaming={false} onAction={(e: ActionEvent) => messages.push(e.humanFriendlyMessage)} />,
    {
      columns: 60,
      rows: 12,
    },
  );
  try {
    await settle();
    await run(host, messages);
  } finally {
    host.unmount();
  }
}

const target = (host: Host, id: string): Target => host.state().targets.find((t) => t.id === id)!;
const cellsOf = (host: Host, id: string) => {
  const t = target(host, id);
  return sliceCells(host.lines()[t.top]!, t.left, t.right).trimEnd();
};
const send = async (host: Host, bytes: string) => {
  await host.feed(bytes);
  await settle();
};

const WIDE = `$q = "大阪"
root = Stack([Card("検索", [Stack([Tag("東京都", "green"), q, go], "row")]), Text("入力: " + $q)])
q = Input("q", "キーワード", $q)
go = Button("送信", @ToAssistant("送信しました"))`;

test("the wide-character program is drawn with the input and the button after fullwidth text on the same row", async () => {
  await withHost(WIDE, async (host) => {
    expect(host.lines()).toEqual([
      "┌──────────────────────────────────────────────────────────┐",
      "│ 検索                                                     │",
      "│ (東京都)  q: 大阪                  [ 送信 ]              │",
      "└──────────────────────────────────────────────────────────┘",
      "入力: 大阪",
    ]);
    expect(host.state().targets).toEqual([
      { id: "q", kind: "input", value: "大阪", top: 2, left: 15, bottom: 3, right: 35 },
      { id: "go", kind: "button", top: 2, left: 37, bottom: 3, right: 45 },
    ]);
  });
});

test("fullwidth text typed after a press on the input is drawn in the input's cells, and the bound text follows on Enter", async () => {
  await withHost(WIDE, async (host) => {
    const q = target(host, "q");
    await send(host, leftClick(q.left + 3, q.top) + CLEAR_DRAFT + "東京タワー");
    expect(cellsOf(host, "q")).toBe("東京タワー");
    expect(host.lines()[4]).toBe("入力: 大阪");
    await send(host, ENTER);
    expect(cellsOf(host, "q")).toBe("東京タワー");
    expect(host.lines()[4]).toBe("入力: 東京タワー");
  });
});

test("a press clicks the button only inside its cells, which start after the fullwidth text", async () => {
  await withHost(WIDE, async (host, messages) => {
    const go = target(host, "go");
    await send(host, leftClick(go.left - 1, go.top) + leftClick(go.right, go.top) + leftClick(go.left, go.top + 1));
    expect(messages).toEqual([]);
    await send(host, leftClick(go.left, go.top));
    await send(host, leftClick(go.right - 1, go.top));
    expect(messages).toEqual(["送信しました", "送信しました"]);
  });
});

test("Tab moves the focus by keys alone, a paste lands in the focused input, and Enter clicks the focused button", async () => {
  await withHost(WIDE, async (host, messages) => {
    await send(host, TAB + paste("京都\n市") + ENTER + TAB + ENTER);
    expect(host.state().focus).toBe("go");
    expect(host.lines()[4]).toBe("入力: 大阪京都 市");
    expect(messages).toEqual(["送信しました"]);
  });
});

test("a multi-byte character split across two reads is typed once", async () => {
  await withHost(WIDE, async (host) => {
    const bytes = new TextEncoder().encode("塔");
    await host.feed(TAB + CLEAR_DRAFT);
    await host.feed(bytes.slice(0, 1));
    await host.feed(bytes.slice(1));
    expect(cellsOf(host, "q")).toBe("塔");
  });
});

test("state/002-binding-two-way: the typed text is drawn in the input's cells and in the text bound to it", async () => {
  await withHost(fixture("state/002-binding-two-way"), async (host) => {
    expect(cellsOf(host, "search")).toBe("Search");
    const search = target(host, "search");
    await send(host, leftClick(search.left, search.top) + "late" + ENTER);
    expect(cellsOf(host, "search")).toBe("late");
    expect(host.lines()).toContain("You typed: late");
  });
});

test("actions/002-one-action: a click on Pick B is drawn in the text that reads $sel", async () => {
  await withHost(fixture("actions/002-one-action"), async (host) => {
    expect(host.lines().at(-1)).toBe("a");
    const pick = target(host, "pick");
    expect(cellsOf(host, "pick")).toBe("[ Pick B ]");
    await send(host, leftClick(pick.left, pick.top));
    expect(host.lines().at(-1)).toBe("b");
  });
});

test("a program that draws past the screen stops the host, because the layout's cells are then not the terminal's", async () => {
  const many = Array.from({ length: 30 }, (_, i) => `b${i}`);
  const host = mountHost(
    <Renderer
      response={`root = Stack([${many.join(", ")}])\n${many.map((b) => `${b} = Button("${b}", @ToAssistant("${b}"))`).join("\n")}\n`}
      library={library}
      isStreaming={false}
    />,
  );
  try {
    await settle();
    expect(() => host.state()).toThrow("draws past the 80x24 screen");
  } finally {
    host.unmount();
  }
});
