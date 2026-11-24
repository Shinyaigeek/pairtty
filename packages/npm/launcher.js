#!/usr/bin/env node
// The `pairtty` npm package's bin. The binary itself is in the platform package npm picked by `os` and `cpu`.
"use strict";
const { spawn } = require("node:child_process");
const { dirname, join } = require("node:path");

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
