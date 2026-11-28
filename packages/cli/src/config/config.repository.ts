import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ConfigError } from "@pairtty/ui/config/config.model";

const configPath = () => process.env.PAIRTTY_CONFIG || join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "pairtty", "config.toml");

export type ConfigFile = { path: string } & ({ missing: true } | { raw: unknown } | { errors: ConfigError[] });

export function readConfigFile(): ConfigFile {
  const path = configPath();
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return { path, missing: true };
    return { path, errors: [{ path: "", message: `cannot read: ${(e as NodeJS.ErrnoException).code ?? (e as Error).message}` }] };
  }
  try {
    return { path, raw: Bun.TOML.parse(text) };
  } catch (e) {
    return { path, errors: [{ path: "", message: `not valid TOML: ${(e as Error).message}` }] };
  }
}

export const configFileExists = (path: string) => existsSync(path);
