import { self } from "../self.repository.ts";

export const dailyPruneOff = () => process.env.PAIRTTY_PRUNE === "0";

export function spawnPrune(olderThan: string, session: string) {
  const argv = [...self(), "prune", "--older-than", olderThan, "--session", session];
  try {
    Bun.spawn(argv, { env: process.env, detached: true, stdio: ["ignore", "ignore", "ignore"] }).unref();
  } catch {}
}
