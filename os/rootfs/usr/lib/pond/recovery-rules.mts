// When a Pond that finished setup opens its page on the home network again, for the owner's recovery code: the rule of
// recovery-watch.mts, which reads Tailscale and acts.
import type { Status } from "./tailnet.mts";

/** Where it says, for the units that need to know, that the page is open for recovery. */
export const FLAG = "/run/pond/recovery";

/** How long a Pond is signed out before its page opens: a reboot, or Tailscale starting, shouldn't open it. */
export const AFTER_MS = 120_000;

/** What the watcher has seen: since when Tailscale has said the box is signed out, if it has. */
export interface Seen {
  readonly signedOutSince: number | null;
}

/**
 * Whether the page should be open, from what Tailscale says. Only after setup, which has a page of its own before, and only
 * once Tailscale has said "needs login" for the whole of `afterMs`: not starting, not stopped, not running, and not unknown.
 */
export function decide(status: Status | undefined, setupDone: boolean, seen: Seen, now: number, afterMs = AFTER_MS): { readonly seen: Seen; readonly open: boolean } {
  if (!setupDone || status === undefined) return { seen: { signedOutSince: null }, open: false };
  if (status.BackendState !== "NeedsLogin") return { seen: { signedOutSince: null }, open: false };
  const since = seen.signedOutSince ?? now;
  return { seen: { signedOutSince: since }, open: now - since >= afterMs };
}
