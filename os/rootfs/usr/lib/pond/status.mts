// What the Pond tells Mayfly of itself, in /run/pond/status.json, which screen.mts writes every ten seconds and the owner page reads
// to show the Pond's lights, its shell and its time zone. Nothing secret is in it: not the owner's account, and no code.
import type { Check } from "./screen-view.mts";
import type { ShellStatus } from "./shell-rules.mts";

export interface PondStatus {
  /** When this was written, in milliseconds, so a page can tell a Pond that stopped from one that is well. */
  readonly at: number;
  /** The Pond's name on its tailnet, once it has joined one. */
  readonly host: string | null;
  readonly checks: readonly Check[];
  readonly shell: ShellStatus;
  readonly timezone: string;
}

/** The status as it is written: a copy of the parts, so nothing else a caller holds can end up in the file. */
export function statusToWrite({ at, host, checks, shell, timezone }: PondStatus): PondStatus {
  return {
    at,
    host,
    checks: checks.map(({ name, light, text }) => ({ name, light, text })),
    shell: { keys: [...shell.keys], running: shell.running, command: shell.command },
    timezone,
  };
}
