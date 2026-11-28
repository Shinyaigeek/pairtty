import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { basename, join } from "node:path";
import { listDocs } from "../doc/doc.repository.ts";
import { claimFeedback } from "../feedback/feedback.repository.ts";
import { root } from "../home.repository.ts";
import { liveViewers } from "../viewers.repository.ts";
import { PANE_VARS, validName, type Session, type SessionInfo } from "./session.model.ts";

// The CLI and the MCP server must agree on the session. Claude Code's session id would not do: /clear changes it for the CLI but not the MCP server.
export function agentSessionName(explicit?: string): string {
  const pane = PANE_VARS.map((v) => process.env[v]).find(Boolean);
  const raw = explicit || process.env.PAIRTTY_SESSION || pane || claudeSession() || "default";
  return raw.replace(/[^\w.-]/g, "_");
}

function claudeSession(): string | null {
  const pid = agentProcess();
  return pid === null ? null : `claude-${pid}`;
}

// The MCP server does not see CLAUDE_PID, so walk up to the nearest ancestor named `claude`.
export function agentProcess(): number | null {
  let pid = process.ppid;
  for (let hop = 0; hop < 32 && pid > 1; hop++) {
    const p = parentAndName(pid);
    if (!p) return null;
    if (p.name === "claude") return pid;
    pid = p.ppid;
  }
  return null;
}

function parentAndName(pid: number): { ppid: number; name: string } | null {
  try {
    if (process.platform === "linux") {
      const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
      // The comm before the last ")" may itself hold spaces and parentheses; state and ppid follow it.
      const ppid = Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1]);
      return { ppid, name: readFileSync(`/proc/${pid}/comm`, "utf8").trim() };
    }
    const m = /^\s*(\d+)\s+(.+)$/.exec(
      Bun.spawnSync(["ps", "-o", "ppid=,comm=", "-p", String(pid)])
        .stdout.toString()
        .trim(),
    );
    return m ? { ppid: Number(m[1]), name: basename(m[2]!) } : null;
  } catch {
    return null;
  }
}

export function session(name: string): Session {
  if (!validName(name)) throw new Error(`invalid session name "${name}" (letters, digits, . _ - only, not just dots)`);
  const dir = join(root(), name);
  return {
    name,
    dir,
    docs: join(dir, "docs"),
    feedback: join(dir, "feedback.jsonl"),
    claims: join(dir, "claims"),
    cursor: join(dir, "cursor"),
    meta: join(dir, "meta.json"),
    launches: join(dir, "launches"),
  };
}

export function listSessions(): SessionInfo[] {
  if (!existsSync(root())) return [];
  const elsewhere = new Set(liveViewers().flatMap((v) => (v.pid === process.pid ? [] : [v.session])));
  const out: SessionInfo[] = [];
  for (const name of readdirSync(root())) {
    if (!validName(name)) continue;
    const ch = session(name);
    const ids = listDocs(ch);
    if (!ids.length) continue;
    let cwd = "";
    try {
      cwd = JSON.parse(readFileSync(ch.meta, "utf8")).cwd ?? "";
    } catch {}
    out.push({ name, label: cwd ? `${basename(cwd)} · ${name}` : name, latest: ids.at(-1)!, viewer: elsewhere.has(name) });
  }
  return out.sort((a, b) => (a.latest! < b.latest! ? 1 : -1));
}

// Pending feedback is claimed and handed to nobody rather than deleted, so a consumer taking at the same moment either got it first or finds nothing (formal/decisions/0002).
export function clearSession(ch: Session) {
  rmSync(ch.docs, { recursive: true, force: true });
  claimFeedback(ch, false);
  rmSync(`${ch.cursor}.lock`, { force: true });
  rmSync(ch.meta, { force: true });
}
