import { join } from "node:path";

export const self = () => (import.meta.path.startsWith("/$bunfs/") ? [process.execPath] : [process.execPath, join(import.meta.dir, "cli.command.ts")]);
