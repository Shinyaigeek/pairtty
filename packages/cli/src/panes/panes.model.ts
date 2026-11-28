import type { Multiplexer } from "../config/config.model.ts";

export type Launch = { mux: Multiplexer } & ({ opened: string | null } | { starting: true } | { failed: string });
