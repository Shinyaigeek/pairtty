import { formatConfigErrors, type Config } from "./config/config.model.ts";
import { loadConfig } from "./config/config.usecase.ts";
import { docToReplace, showSource } from "./show/show.usecase.ts";
import { whereText } from "./show/show.view.ts";
import { guide } from "@pairtty/ui/guide.view";
import { formatErrors } from "@pairtty/ui/lang/lang.model";
import { clearSession } from "@pairtty/store/session/session.repository";
import { waitFeedback } from "@pairtty/store/feedback/feedback.repository";
import type { Session } from "@pairtty/store/session/session.model";
import { version } from "../package.json" with { type: "json" };
import { pluginRootVersion } from "./version/version.repository.ts";
import { staleNotice } from "./version/version.model.ts";
import { argumentProblems, type Arguments, type InputSchema } from "./tool.model.ts";

type Json = null | boolean | number | string | readonly Json[] | { [k: string]: Json };
type Request = { jsonrpc: "2.0"; id?: number | string | null; method: string; params?: Record<string, unknown> };
type ToolResult = { content: { type: "text"; text: string }[]; isError?: boolean };

const USE = "Use it only when the user asks to see something visually (a diagram, table, chart, comparison, a choice to click).";
const START = "Call get_ui_guide once for the OpenUI Lang guide, then render_ui.";

function instructions(): string {
  const loaded = loadConfig();
  if (loaded.ok && loaded.config.viewer.open !== "never")
    return `pairtty draws UI in a terminal pane running \`pairtty view\`. When none shows your session, pairtty opens one in a new pane of your terminal multiplexer (herdr, tmux, zellij, WezTerm or kitty) if you run inside one, and render_ui says when it did.
${USE}
Say a pane was opened only when render_ui reports that pairtty opened one. ${START}`;
  return `pairtty draws UI in a terminal pane the user opens themselves with \`pairtty view\`.
${USE}
Never claim a pane or window was opened; pairtty never opens one. ${START}`;
}

const text = (t: string, isError = false): ToolResult => ({ content: [{ type: "text", text: t }], ...(isError ? { isError } : {}) });

function withConfig(fn: (c: Config) => ToolResult): ToolResult {
  const r = loadConfig();
  return r.ok ? fn(r.config) : text(`pairtty's config file has errors, which the user needs to fix:\n${formatConfigErrors(r)}`, true);
}

type Tool<S extends InputSchema = InputSchema> = {
  description: string;
  inputSchema: S;
  withStaleNotice?: true;
  call(args: Arguments<S>, ch: Session, stop: AbortSignal): Promise<ToolResult> | ToolResult;
};

// tools/call runs argumentProblems against inputSchema before call, which is what makes call's argument type true.
const checked = <const S extends InputSchema>(t: Tool<S>) => t as unknown as Tool;

const tools: Record<string, Tool> = {
  render_ui: checked({
    withStaleNotice: true,
    description:
      "Render an OpenUI Lang program in the user's pairtty viewer. Call get_ui_guide first for the components. " +
      "Arguments: `source` (required, the program), `title`, `base_dir` (where relative Image paths resolve) and `replace`. " +
      "Errors come back as `line N: message`: fix those statements and call again. Statement names are the statementId in feedback. " +
      "To update a doc you drew earlier (progress, steps, a status table), pass its id as `replace`; it is redrawn in place instead of adding a doc.",
    inputSchema: {
      type: "object",
      properties: {
        source: { type: "string", description: "OpenUI Lang program; must define `root = Component(...)`" },
        title: { type: "string", description: "document title shown in the viewer header" },
        base_dir: { type: "string", description: "directory that relative Image paths resolve against (default: server cwd)" },
        replace: {
          type: "string",
          description:
            "id of a doc this session rendered earlier, as returned in `Rendered doc <id>`; the doc is redrawn in place with this source instead of adding a new doc. Use it when you update progress or a status you already drew.",
        },
      },
      required: ["source"],
      additionalProperties: false,
    },
    call({ source, title, base_dir: baseDir = process.cwd(), replace: id }, ch) {
      const found = id === undefined ? undefined : docToReplace(ch, id);
      if (found && "error" in found)
        return text(`Cannot replace: ${found.error}. Call render_ui without replace to draw a new doc, and pass the id it returns next time.`, true);
      const replace = found?.doc;
      return withConfig((config) => {
        const r = showSource(ch, source, { baseDir, title, replace }, config);
        if (!r.ok)
          return text(`pairtty rejected the program. Fix these statements and call render_ui again:\n${formatErrors(r.errors).replace(/^/gm, "line ")}`, true);
        const warn = r.warnings.length ? `\nWarnings:\n${formatErrors(r.warnings).replace(/^/gm, "line ")}` : "";
        return text(
          `${replace ? "Replaced" : "Rendered"} doc ${r.doc.id}. ${whereText(ch, r.viewer, r.replaced)}\nStatement ids: ${r.statements.join(", ")}${warn}`,
        );
      });
    },
  }),
  get_ui_guide: checked({
    withStaleNotice: true,
    description: "Return the pairtty guide: OpenUI Lang syntax, every component with its arguments, and examples. Takes no arguments.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    call: () => withConfig((c) => text(guide(c.components))),
  }),
  await_feedback: checked({
    description:
      "Wait for the user's response in the viewer: Choice answers, Input answers, comments on blocks, or free-form questions. " +
      "Returns JSON lines with docId, statementId (the statement name), kind (choice, input, comment, ask), the text or chosen values, statement (that statement's source) and the doc's title. " +
      "One optional argument: `timeout_s`, the seconds to wait (default 300).",
    inputSchema: {
      type: "object",
      properties: { timeout_s: { type: "number", description: "seconds to wait (default 300)" } },
      additionalProperties: false,
    },
    async call({ timeout_s: timeout = 300 }, ch, stop) {
      const items = await waitFeedback(ch, timeout * 1000, { signal: stop });
      if (items.length) return text(items.map((i) => JSON.stringify(i)).join("\n"));
      return text(stop.aborted ? "Stopped waiting: the request was cancelled or the client closed its input." : `No feedback within ${timeout}s.`);
    },
  }),
  clear_ui: checked({
    description: "Remove every document and pending feedback from this agent's session. Takes no arguments.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    call(_args, ch) {
      clearSession(ch);
      return text(`Cleared session ${ch.name}.`);
    },
  }),
};

const PROTOCOL = "2025-06-18";

async function handle(req: Request, ch: Session, stop: AbortSignal, notice: string | undefined): Promise<Json | undefined> {
  switch (req.method) {
    case "initialize":
      return {
        protocolVersion: typeof req.params?.protocolVersion === "string" ? req.params.protocolVersion : PROTOCOL,
        capabilities: { tools: {} },
        serverInfo: { name: "pairtty", version },
        instructions: instructions(),
      };
    case "ping":
      return {};
    case "tools/list":
      return { tools: Object.entries(tools).map(([name, t]) => ({ name, description: t.description, inputSchema: t.inputSchema })) };
    case "tools/call": {
      const name = String(req.params?.name ?? "");
      const tool = Object.hasOwn(tools, name) ? tools[name] : undefined;
      if (!tool) throw Object.assign(new Error(`unknown tool ${name}`), { code: -32602 });
      const args = req.params?.arguments ?? {};
      const problems = argumentProblems(name, tool.inputSchema, args);
      const result = problems ? text(problems, true) : await tool.call(args as Arguments<InputSchema>, ch, stop);
      if (notice && tool.withStaleNotice) {
        const t = result.content[0]!.text;
        result.content[0]!.text = result.isError ? `${t}\n${notice}` : `${notice}\n${t}`;
      }
      return result as unknown as Json;
    }
    default:
      if (req.method.startsWith("notifications/")) return undefined;
      throw Object.assign(new Error(`method not found: ${req.method}`), { code: -32601 });
  }
}

export async function runMcp(ch: Session, input: AsyncIterable<Uint8Array> = Bun.stdin.stream(), write = (line: string) => process.stdout.write(line)) {
  const notice = staleNotice(version, pluginRootVersion());
  const send = (msg: Json) => write(JSON.stringify(msg) + "\n");
  const clientGone = new AbortController();
  const inFlight = new Map<Request["id"], AbortController>();
  const onLine = async (line: string) => {
    let req: Request;
    try {
      req = JSON.parse(line);
    } catch {
      return send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } });
    }
    if (typeof req?.method !== "string") return send({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "invalid request" } });
    if (req.method === "notifications/cancelled") return inFlight.get(req.params?.requestId as Request["id"])?.abort();
    const isRequest = req.id !== undefined && req.id !== null;
    const cancelled = new AbortController();
    if (isRequest) inFlight.set(req.id, cancelled);
    try {
      const result = await handle(req, ch, AbortSignal.any([clientGone.signal, cancelled.signal]), notice);
      if (isRequest && !cancelled.signal.aborted) send({ jsonrpc: "2.0", id: req.id!, result: result ?? {} });
    } catch (e) {
      if (isRequest && !cancelled.signal.aborted)
        send({ jsonrpc: "2.0", id: req.id!, error: { code: (e as { code?: number }).code ?? -32603, message: (e as Error).message } });
    } finally {
      if (inFlight.get(req.id) === cancelled) inFlight.delete(req.id);
    }
  };
  const decoder = new TextDecoder();
  let buf = "";
  for await (const chunk of input) {
    buf += decoder.decode(chunk, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line) void onLine(line);
    }
  }
  clientGone.abort();
}
