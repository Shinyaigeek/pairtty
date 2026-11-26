import { expect, spyOn, test } from "bun:test";
import { join } from "node:path";
import { freshSession, real, store } from "./hold.ts";

const viewers = () => join(process.env.PAIRTTY_HOME!, "viewers");

test("NoHiddenViewer holds: a reader that found a dead viewer's file does not remove the file of a new viewer with the same pid", () => {
  const ch = freshSession();
  // A viewer with this process's pid was killed and left its file. This process is the new viewer that got the pid.
  real.mkdirSync(viewers(), { recursive: true });
  real.writeFileSync(join(viewers(), `${process.pid}.json`), JSON.stringify({ pid: process.pid, session: "old" }));
  const kill = spyOn(process, "kill").mockImplementationOnce(() => {
    // The reader has read the dead viewer's file and finds its pid dead. The new viewer starts before the reader removes the file.
    store.claimViewer(ch);
    throw Object.assign(new Error("kill ESRCH"), { code: "ESRCH" });
  });
  try {
    expect(store.liveViewers()).toEqual([]);
  } finally {
    kill.mockRestore();
  }
  expect(store.liveViewers()).toEqual([{ pid: process.pid, session: ch.name }]);
  store.releaseViewer();
});

test("a reader lists a running viewer with the session it switched to, and drops the file of a dead one", () => {
  const ch = freshSession();
  store.claimViewer(store.session("first"));
  store.claimViewer(ch);
  real.writeFileSync(join(viewers(), "2147483646.json"), JSON.stringify({ pid: 2147483646, session: "dead" }));
  expect(store.liveViewers()).toEqual([{ pid: process.pid, session: ch.name }]);
  expect(real.readdirSync(viewers()).filter((f) => f.includes("2147483646"))).toEqual([]);
  store.releaseViewer();
  expect(store.liveViewers()).toEqual([]);
});
