import { test } from "bun:test";
import { dlopen } from "bun:ffi";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import tty from "node:tty";

const ROOT = join(import.meta.dir, "../../..");
const CLI = join(ROOT, "packages/cli/src/cli.command.ts");
const REAL_STDOUT = 3;
const REAL_STDERR = 4;
const DEV_NULL = 5;
const SIGNALS = { SIGHUP: 1, SIGINT: 2, SIGTERM: 15 } as const;

class Exit extends Error {}

const flushed = (stream: NodeJS.WriteStream) => new Promise<void>((done) => stream.write("", () => done()));

async function runCli(args: string[]) {
  const { dup2 } = dlopen("libc.so.6", { dup2: { args: ["i32", "i32"], returns: "i32" } }).symbols;
  // bun test prints its file header on the first write to stderr; spend it on /dev/null before the product owns the stream.
  console.error("");
  dup2(REAL_STDOUT, 1);
  dup2(REAL_STDERR, 2);
  // Bun fixed the kind of process.stdout while it was still /dev/null, so a terminal needs a stream of its own and its own resize.
  if (tty.isatty(1)) {
    const terminal = new tty.WriteStream(1) as tty.WriteStream & { _refreshSize(): void };
    Object.defineProperty(process, "stdout", { value: terminal, configurable: true });
    process.on("SIGWINCH", () => terminal._refreshSize());
  }

  let code = 0;
  const exited = Promise.withResolvers<void>();
  // A real process.exit skips the coverage report, so the product's exit only ends the test.
  process.exit = ((c?: number) => {
    code = c ?? (typeof process.exitCode === "number" ? process.exitCode : 0);
    exited.resolve();
    throw new Exit();
  }) as typeof process.exit;
  const crash = (e: unknown) => {
    if (e instanceof Exit || process.listenerCount("uncaughtException") > 1) return;
    console.error(e);
    code = 1;
    exited.resolve();
  };
  process.on("uncaughtException", crash);
  process.on("unhandledRejection", crash);
  for (const [name, n] of Object.entries(SIGNALS))
    process.on(name, () => {
      if (process.listenerCount(name) > 1) return;
      code = 128 + n;
      exited.resolve();
    });

  process.argv = [process.argv[0]!, CLI, ...args];
  const main = import(CLI).then(
    () => true,
    (e) => {
      if (e instanceof Exit) return false;
      console.error(e);
      code = 1;
      return false;
    },
  );
  // The viewer returns from main and lives on its event loop until it exits.
  await Promise.race([args[0] === "view" ? main.then((ok) => (ok ? exited.promise : undefined)) : main, exited.promise]);
  await Promise.all([flushed(process.stdout), flushed(process.stderr)]);
  dup2(DEV_NULL, 1);
  dup2(DEV_NULL, 2);
  writeFileSync(process.env.PAIRTTY_COV_CODE!, String(code));
}

async function loadEverySource() {
  for await (const file of new Bun.Glob("packages/*/src/**/*.{ts,tsx}").scan({ cwd: ROOT, absolute: true })) await import(file);
}

test(
  "pairtty under coverage",
  async () => {
    if (process.env.PAIRTTY_COV_BASELINE) return loadEverySource();
    await runCli(Array.from({ length: Number(process.env.PAIRTTY_COV_ARGC) }, (_, i) => process.env[`PAIRTTY_COV_ARG_${i}`]!));
  },
  2 ** 31 - 1,
);
