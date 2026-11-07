// Drives the real viewer inside a private tmux server and asserts on the captured screen.
// Usage: bun scripts/e2e.ts [--bin path/to/pairtty]   (defaults to `bun packages/cli/src/cli.ts`)
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
const binIdx = process.argv.indexOf("--bin");
const PAIRTTY = binIdx > 0 ? [process.argv[binIdx + 1]!] : ["bun", join(ROOT, "packages/cli/src/cli.ts")];
const HOME = mkdtempSync(join(tmpdir(), "pairtty-e2e-"));
const SOCK = `pairtty-e2e-${process.pid}`;
// The agent side of every command is one session, as one herdr pane would be.
const env = { ...process.env, PAIRTTY_HOME: HOME, PAIRTTY_IMAGES: "0", PAIRTTY_SESSION: "agent-a" };

const sh = (cmd: string[], input?: string) => {
  const r = Bun.spawnSync(cmd, { env, stdin: input === undefined ? "ignore" : new TextEncoder().encode(input) });
  return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
};
const tmux = (...args: string[]) => sh(["tmux", "-L", SOCK, ...args]);
const screen = () => tmux("capture-pane", "-p", "-t", "e2e").out;
const keys = (...k: string[]) => tmux("send-keys", "-t", "e2e", ...k);
const text = (t: string) => tmux("send-keys", "-t", "e2e", "-l", t);
const pairtty = (...args: string[]) => sh([...PAIRTTY, ...args]);

let failures = 0;
function check(ok: boolean, what: string, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${what}${!ok && detail ? `\n${detail}` : ""}`);
  if (!ok) failures++;
}
async function until(pred: (s: string) => boolean, ms = 3000): Promise<string> {
  const end = Date.now() + ms;
  let s = screen();
  while (!pred(s) && Date.now() < end) {
    await Bun.sleep(50);
    s = screen();
  }
  return s;
}
const contentLine = (s: string) => s.split("\n")[1] ?? "";
const flags = (target: string) => tmux("display", "-p", "-t", target, "#{mouse_any_flag} #{mouse_sgr_flag}").out.trim();

/** The 1-based cell of the nth `text` on screen at or below the first line containing `below`. */
function locate(s: string, text: string, below = "", nth = 0): { x: number; y: number } | null {
  const lines = s.split("\n");
  const from = below ? lines.findIndex((l) => l.includes(below)) : 0;
  if (from < 0) return null;
  for (let y = from; y < lines.length; y++) {
    const i = lines[y]!.indexOf(text);
    if (i >= 0 && nth-- === 0) return { x: Bun.stringWidth(lines[y]!.slice(0, i)) + 1, y: y + 1 };
  }
  return null;
}
/** Write an SGR mouse report into the pane, as the terminal (herdr, tmux) would forward it. */
const sgrMouse = (b: number, p: { x: number; y: number }, up = false) => text(`\x1b[<${b};${p.x};${p.y}${up ? "m" : "M"}`);
async function click(text_: string, below = "", nth = 0) {
  const p = locate(screen(), text_, below, nth);
  if (!p) return false;
  sgrMouse(35, p);
  sgrMouse(0, p);
  sgrMouse(0, p, true);
  await Bun.sleep(120);
  return true;
}
const nextFeedback = () => JSON.parse(pairtty("feedback", "--wait", "--timeout", "3").out.trim().split("\n")[0] || "{}");

try {
  const before = sh(["pgrep", "-fc", "pairtty.* view"]).out.trim();
  const shown = pairtty("show", join(ROOT, "examples/interactive.oui"));
  check(shown.code === 0 && /no viewer is open/.test(shown.out), "show without a viewer stores the doc and says no viewer is open", shown.out + shown.err);
  check(sh(["pgrep", "-fc", "pairtty.* view"]).out.trim() === before, "show did not start a viewer process");
  check(tmux("list-sessions").code !== 0, "show did not create any tmux session");
  if (process.env.HERDR_ENV === "1") {
    const panes = () => (sh(["herdr", "pane", "list"]).out.match(/"pane_id"/g) ?? []).length;
    const n = panes();
    pairtty("show", "--session", "herdr-check", join(ROOT, "examples/code.oui"));
    check(panes() === n, "show did not open a herdr pane");
  }

  tmux("new-session", "-d", "-s", "e2e", "-x", "100", "-y", "30", `${PAIRTTY.join(" ")} view; echo VIEWER-EXITED; cat -v`);
  let s = await until((x) => x.includes("Pick a database"));
  check(s.includes("Pick a database") && s.includes("Which one should I wire up?"), "viewer renders the latest stored doc", s);

  const again = pairtty("show", join(ROOT, "examples/layout.oui"));
  check(/open viewer/.test(again.out), "show reports the open viewer", again.out);
  s = await until((x) => x.includes("Weekly status"));
  check(s.includes("Weekly status") && s.includes("2/2"), "viewer live-updates to the new doc", s);

  keys("[");
  s = await until((x) => x.includes("Pick a database"));
  check(s.includes("Pick a database") && s.includes("history") && s.includes("1/2"), "[ goes back in history", s);
  pairtty("show", join(ROOT, "examples/charts.oui"));
  s = await until((x) => x.includes("newer doc"));
  check(s.includes("Pick a database") && s.includes("press ] to view"), "a new doc while in history shows a notice instead of jumping", s);
  keys("]");
  s = await until((x) => x.includes("Weekly status"));
  check(s.includes("Weekly status"), "] goes forward in history", s);
  keys("]");
  s = await until((x) => x.includes("Sessions per day"));
  check(s.includes("Sessions per day") && s.includes("3/3"), "] reaches the newest doc", s);

  pairtty("show", join(ROOT, "examples/structured.oui"));
  s = await until((x) => x.includes("Latency by service"));
  const top = contentLine(s);
  keys("j", "j", "j");
  s = await until((x) => contentLine(x) !== top);
  check(contentLine(s) !== top, "j scrolls down", s);
  keys("k", "k", "k");
  s = await until((x) => contentLine(x) === top);
  check(contentLine(s) === top, "k scrolls back up", s);
  keys("PPage");
  keys("NPage");
  s = await until((x) => !x.includes("Latency by service"));
  check(!s.includes("Latency by service"), "PgDn pages down", s);
  keys("PPage");
  s = await until((x) => x.includes("Latency by service"));
  check(s.includes("Latency by service"), "PgUp pages back up", s);

  pairtty("show", join(ROOT, "examples/interactive.oui"));
  s = await until((x) => x.includes("4/4") || x.includes("5/5"));
  pairtty("feedback");
  keys("Tab");
  s = await until((x) => x.includes("▌"));
  check(s.includes("▌") && /context\s+c comment/.test(s), "Tab focuses the first block and marks it in the gutter", s);
  keys("c");
  text("ここは 2k writes/s じゃなくて 5k です");
  keys("Enter");
  s = await until((x) => x.includes("comment sent"));
  const comment = pairtty("feedback", "--wait", "--timeout", "3");
  const c = JSON.parse(comment.out.trim().split("\n")[0] || "{}");
  check(c.kind === "comment" && c.statementId === "context" && c.text === "ここは 2k writes/s じゃなくて 5k です" && !!c.docId, "c comments on the focused block (Japanese text)", comment.out);

  for (let i = 0; i < 4 && !screen().includes("pick_db  "); i++) {
    keys("Tab");
    await Bun.sleep(80);
  }
  s = screen();
  check(/pick_db\s+↑↓ space Enter/.test(s), "Tab reaches the Choice block", s);
  keys("Down", "Down", "Enter");
  s = await until((x) => x.includes("sent: Let me think"));
  const choice = JSON.parse(pairtty("feedback", "--wait", "--timeout", "3").out.trim() || "{}");
  check(s.includes("✓ sent: Let me think") && choice.kind === "choice" && choice.statementId === "pick_db" && choice.value?.[0] === "Let me think", "Choice: arrows + Enter sends the answer", JSON.stringify(choice));

  keys("Tab");
  await until((x) => /extras\s+↑↓/.test(x));
  keys("Space", "Down", "Down", "Space", "Enter");
  s = await until((x) => x.includes("sent: metrics, a runbook"));
  const multi = JSON.parse(pairtty("feedback", "--wait", "--timeout", "3").out.trim() || "{}");
  check(JSON.stringify(multi.value) === '["metrics","a runbook"]' && multi.statementId === "extras", "multi Choice: space toggles, Enter sends all picks", JSON.stringify(multi));

  const waiter = Bun.spawn([...PAIRTTY, "feedback", "--wait", "--timeout", "5"], { env, stdout: "pipe" });
  await Bun.sleep(300);
  keys("a");
  text("why not both?");
  keys("Enter");
  const asked = JSON.parse((await new Response(waiter.stdout).text()).trim() || "{}");
  check(asked.kind === "ask" && asked.text === "why not both?" && !!asked.docId, "a asks a free-form question; a blocked `feedback --wait` returns it", JSON.stringify(asked));


  const mouseDoc = join(HOME, "mouse.oui");
  writeFileSync(
    mouseDoc,
    `title = "Mouse check"
root = Stack([note, pick, many, ttl, tail])
note = Text("クリックでコメントできるか確かめる")
pick = Choice("Which store?", ["Redis", "Postgres"])
many = Choice("Also set up:", ["metrics", "alerts", "runbook"], true)
ttl = Input("TTL はどれくらい?", "e.g. 24h")
tail = List(${JSON.stringify(Array.from({ length: 20 }, (_, i) => `item ${i + 1}`))})
`,
  );
  pairtty("show", mouseDoc);
  s = await until((x) => x.includes("Mouse check"));
  check(flags("e2e") === "1 1", "the viewer asks for any-motion SGR mouse reports", flags("e2e"));
  pairtty("feedback");

  sgrMouse(35, locate(s, "クリックで")!);
  s = await until((x) => x.includes("💬"));
  const marker = locate(s, "💬");
  check(!!marker && marker.y === locate(s, "クリックで")!.y && marker.x === 98, "hovering a block shows 💬 at the right edge of its first row", s);
  sgrMouse(0, marker!);
  sgrMouse(0, marker!, true);
  s = await until((x) => x.includes("comment on note"));
  check(s.includes("comment on note") && /\[送信\] \[キャンセル\]/.test(s), "clicking 💬 opens a comment box with 送信 and キャンセル under the block", s);
  text("ここは");
  tmux("send-keys", "-t", "e2e", "-H", "e6", "97");
  await Bun.sleep(60);
  tmux("send-keys", "-t", "e2e", "-H", "a5");
  text("本語");
  s = await until((x) => x.includes("ここは日本語"));
  const caret = tmux("display", "-p", "-t", "e2e", "#{cursor_x} #{cursor_y} #{cursor_flag}").out.trim();
  const typed = locate(s, "ここは日本語")!;
  check(caret === `${typed.x - 1 + 12} ${typed.y - 1} 1`, "Japanese typed into the box, a UTF-8 char split across two reads included; the terminal caret sits after it (2 cells per char)", `${caret} vs text at ${JSON.stringify(typed)}\n${s}`);
  sgrMouse(0, { x: typed.x + 6, y: typed.y });
  sgrMouse(0, { x: typed.x + 6, y: typed.y }, true);
  await Bun.sleep(100);
  text("!");
  s = await until((x) => x.includes("ここは!日本語"));
  check(s.includes("ここは!日本語"), "a click inside the text moves the caret there", s);
  await click("[送信]", "comment on note");
  const cm = nextFeedback();
  check(cm.kind === "comment" && cm.statementId === "note" && cm.text === "ここは!日本語", "clicking 送信 sends the comment", JSON.stringify(cm));

  await click("( ) Postgres");
  s = await until((x) => x.includes("(•) Postgres"));
  check(s.includes("(•) Postgres"), "clicking a single Choice option selects it", s);
  await click("[送信]", "Which store?");
  const pk = nextFeedback();
  s = await until((x) => x.includes("✓ sent: Postgres"));
  check(pk.kind === "choice" && pk.statementId === "pick" && pk.value?.join() === "Postgres" && s.includes("✓ sent: Postgres"), "clicking 送信 sends the Choice and shows it as sent", JSON.stringify(pk));

  await click("[ ] metrics");
  await click("[ ] runbook");
  await click("[ ] alerts");
  await click("[x] alerts");
  await click("[送信]", "Also set up:");
  const mc = nextFeedback();
  check(JSON.stringify(mc.value) === '["metrics","runbook"]' && mc.statementId === "many", "clicks toggle a multi Choice", JSON.stringify(mc));

  await click("e.g. 24h");
  tmux("set-buffer", "二日\nくらい");
  tmux("paste-buffer", "-p", "-t", "e2e");
  s = await until((x) => x.includes("二日 くらい"));
  keys("Enter");
  const inp = nextFeedback();
  s = await until((x) => x.includes("✓ sent: 二日 くらい"));
  check(inp.kind === "input" && inp.statementId === "ttl" && inp.text === "二日 くらい" && !s.includes("e.g. 24h"), "Input: click the field, bracketed paste, Enter sends input feedback", JSON.stringify(inp) + "\n" + s);

  const before_ = contentLine(screen());
  sgrMouse(65, { x: 5, y: 5 });
  s = await until((x) => contentLine(x) !== before_);
  check(contentLine(s) !== before_, "the wheel scrolls down", s);
  sgrMouse(64, { x: 5, y: 5 });
  s = await until((x) => contentLine(x) === before_);
  check(contentLine(s) === before_, "the wheel scrolls back up", s);

  await click("[質問]");
  s = await until((x) => x.includes("ask the agent"));
  text("なぜ?");
  await click("[送信]", "ask the agent");
  const ask = nextFeedback();
  check(ask.kind === "ask" && ask.text === "なぜ?", "footer 質問 opens the ask box and 送信 sends it", JSON.stringify(ask));
  await click("[解除]");
  await click("[◀ 前]");
  s = await until((x) => x.includes("Pick a database"));
  check(s.includes("Pick a database") && s.includes("history"), "footer ◀ 前 goes back in history", s);
  await click("[次 ▶]");
  s = await until((x) => x.includes("Mouse check"));
  check(s.includes("Mouse check"), "footer 次 ▶ goes forward", s);

  const other = pairtty("show", "--session", "agent-b", "--title", "From agent B", join(ROOT, "examples/charts.oui"));
  check(/open viewer is on agent-a/.test(other.out), "show from another session says the viewer is elsewhere", other.out);
  s = await until((x) => x.includes("● 1"));
  check(s.includes("Mouse check") && s.includes("● 1") && !s.includes("From agent B"), "another session's doc only badges the header; the viewer stays put", s);
  keys("s");
  s = await until((x) => x.includes("From agent B"));
  check(s.includes("From agent B") && s.includes("agent-b") && !s.includes("● 1"), "s switches to the session with the new doc", s);
  check(/shown .* in the open viewer/.test(pairtty("show", "--session", "agent-b", join(ROOT, "examples/code.oui")).out), "the viewer now counts as showing agent-b");
  keys("a");
  await until((x) => x.includes("Enter send"));
  text("B から");
  keys("Enter");
  await until((x) => x.includes("question sent"));
  const fromB = JSON.parse(pairtty("feedback", "--session", "agent-b").out.trim() || "{}");
  check(fromB.kind === "ask" && fromB.text === "B から", "feedback sent while on agent-b goes to agent-b", JSON.stringify(fromB));
  check(pairtty("feedback").out === "", "agent-a does not receive agent-b's feedback");

  await click("[⇄");
  s = await until((x) => x.includes("Mouse check"));
  check(s.includes("Mouse check") && s.includes("agent-a"), "clicking the session button switches back", s);

  tmux("resize-window", "-t", "e2e", "-x", "44", "-y", "20");
  // tmux reflows the old screen first; wait for the viewer's own repaint at 44 columns.
  s = await until((x) => x.split("\n").length <= 21 && x.split("\n")[0]!.includes("pairtty") && x.includes("Redis"));
  const lines = s.split("\n");
  check(lines.every((l) => Bun.stringWidth(l) <= 44) && lines[0]!.includes("pairtty") && s.includes("Redis"), "resize re-renders at the new width", s);

  keys("q");
  s = await until((x) => x.includes("VIEWER-EXITED"));
  const alt = tmux("display", "-p", "-t", "e2e", "#{alternate_on} #{cursor_flag}").out.trim();
  check(s.includes("VIEWER-EXITED") && alt === "0 1" && !s.includes("Tab focus"), "q quits, leaves the alternate screen and shows the cursor again", `${alt}\n${s}`);
  check(flags("e2e") === "0 0", "q turns mouse reporting off", flags("e2e"));
  tmux("set-buffer", "PASTED");
  tmux("paste-buffer", "-p", "-t", "e2e");
  s = await until((x) => x.includes("PASTED"));
  check(s.includes("PASTED") && !s.includes("[200~"), "q turns bracketed paste off (a paste reaches the shell without markers)", s);

  tmux("new-session", "-d", "-s", "leak", "-x", "40", "-y", "5", `printf '\\033[?1003h\\033[?1006h\\033[?2004h'; cat -v`);
  await Bun.sleep(300);
  tmux("set-buffer", "X");
  tmux("paste-buffer", "-p", "-t", "leak");
  const leak = await (async () => { const end = Date.now() + 2000; let o = ""; while (Date.now() < end && !o.includes("X")) { await Bun.sleep(50); o = tmux("capture-pane", "-p", "-t", "leak").out; } return o; })();
  check(flags("leak") === "1 1" && leak.includes("^[[200~X"), "instrument check: a program that leaves the modes on is detected by these probes", flags("leak") + "\n" + leak);

  const crashDir = join(HOME, "crash", "docs");
  tmux("new-session", "-d", "-s", "crash", "-x", "80", "-y", "20", `${PAIRTTY.join(" ")} view --session crash; echo VIEWER-EXITED $?; cat -v`);
  await Bun.sleep(200);
  const cs = async (pred: (x: string) => boolean) => { const end = Date.now() + 4000; let o = ""; while (Date.now() < end && !pred(o)) { await Bun.sleep(50); o = tmux("capture-pane", "-p", "-t", "crash").out; } return o; };
  await cs((x) => x.includes("No document yet"));
  check(flags("crash") === "1 1", "the crash viewer has mouse reporting on", flags("crash"));
  writeFileSync(join(crashDir, "zzzzzzzzz-crash.json"), JSON.stringify({ id: "zzzzzzzzz-crash", channel: "crash", source: "root = Nope()", baseDir: "/", createdAt: new Date().toISOString() }));
  const crashed = await cs((x) => x.includes("VIEWER-EXITED"));
  check(/VIEWER-EXITED 1/.test(crashed) && flags("crash") === "0 0", "a viewer crash exits 1 and still turns mouse reporting off", flags("crash") + "\n" + crashed);
  tmux("set-buffer", "AFTERCRASH");
  tmux("paste-buffer", "-p", "-t", "crash");
  const ac = await cs((x) => x.includes("AFTERCRASH"));
  check(!ac.includes("[200~"), "a viewer crash still turns bracketed paste off", ac);
  check(sh(["test", "-e", join(HOME, "viewer.json")]).code !== 0, "viewer released its viewer.json");
  check(/no viewer is open/.test(pairtty("show", join(ROOT, "examples/code.oui")).out), "show after quit reports no viewer again");
  pairtty("clear", "--session", "crash");

  pairtty("show", "--session", "s-old", join(ROOT, "examples/layout.oui"));
  pairtty("show", "--session", "s-new", join(ROOT, "examples/interactive.oui"));
  tmux("new-session", "-d", "-s", "auto", "-x", "100", "-y", "30", `env -u PAIRTTY_SESSION ${PAIRTTY.join(" ")} view; echo VIEWER-EXITED $?; cat -v`);
  const as = async (pred: (x: string) => boolean) => { const end = Date.now() + 4000; let o = ""; while (Date.now() < end && !pred(o)) { await Bun.sleep(50); o = tmux("capture-pane", "-p", "-t", "auto").out; } return o; };
  let a = await as((x) => x.includes("Pick a database"));
  check(a.includes("Pick a database") && a.includes("s-new"), "an unpinned viewer opens the session that drew last", a);
  pairtty("show", "--session", "s-old", join(ROOT, "examples/charts.oui"));
  a = await as((x) => x.includes("● 1"));
  check(a.includes("● 1") && a.includes("Pick a database"), "once open, it stays on its session when another one draws", a);
  tmux("send-keys", "-t", "auto", "s");
  a = await as((x) => x.includes("s-old") && !x.includes("Pick a database"));
  check(a.includes("s-old") && !a.includes("● 1"), "s moves the unpinned viewer to the session that drew", a);
  tmux("send-keys", "-t", "auto", "q");
  a = await as((x) => x.includes("VIEWER-EXITED"));
  check(/VIEWER-EXITED 0/.test(a) && sh(["test", "-e", join(HOME, "viewer.json")]).code !== 0, "q ends the viewer process, not just the screen, and releases viewer.json", a);

  pairtty("show", join(ROOT, "examples/media.oui"));
  tmux("new-session", "-d", "-s", "img", "-x", "100", "-y", "30", `PAIRTTY_IMAGES=1 ${PAIRTTY.join(" ")} view`);
  const img = await (async () => {
    const end = Date.now() + 3000;
    let out = "";
    while (Date.now() < end && !out.includes("brush stroke")) {
      await Bun.sleep(50);
      out = tmux("capture-pane", "-p", "-e", "-t", "img").out;
    }
    return out;
  })();
  const rows = img.split("\n").filter((l) => l.includes("\u{10EEEE}"));
  check(rows.length >= 3 && /\x1b\[38;2;\d+;\d+;\d+m\u{10EEEE}/u.test(img), `forced kitty mode writes unicode placeholder rows (${rows.length} rows)`, img);
  tmux("send-keys", "-t", "img", "q");
} finally {
  tmux("kill-server");
  rmSync(join(process.env.TMUX_TMPDIR ?? "/tmp", `tmux-${process.getuid!()}`, SOCK), { force: true });
  rmSync(HOME, { recursive: true, force: true });
}
console.log(failures ? `\n${failures} check(s) failed` : "\nall checks passed");
process.exit(failures ? 1 : 0);
