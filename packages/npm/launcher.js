#!/usr/bin/env node
"use strict";
const { spawn } = require("node:child_process");
const { dirname, join } = require("node:path");

// Node on musl reports no glibc version, and npm leaves out the platform packages there, which name glibc.
if (process.platform === "linux" && !process.report.getReport().header.glibcVersionRuntime) {
  console.error("pairtty: no build for musl libc (Alpine and the like), only for glibc. Build from source: https://github.com/Shinyaigeek/pairtty#from-source");
  process.exit(1);
}

const name = `pairtty-${process.platform}-${process.arch}`;
let bin;
try {
  bin = join(dirname(require.resolve(`${name}/package.json`)), "bin", "pairtty");
} catch {
  console.error(
    `pairtty: the package ${name} is not installed next to pairtty. pairtty has builds for Linux and macOS on x64 and arm64. Reinstall with optional dependencies on: npm install -g pairtty`,
  );
  process.exit(1);
}

const args = process.argv.slice(2);
if (typeof process.execve === "function") process.execve(bin, [bin, ...args], process.env);

const child = spawn(bin, args, { stdio: "inherit" });
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => child.kill(signal));
child.on("error", (e) => {
  console.error(`pairtty: cannot run ${bin}: ${e.message}`);
  process.exit(1);
});
child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  process.exit(code ?? 1);
});
