// What setup shows at each step, from what Tailscale and Mayfly say, and who may ask: the one who brought the setup code.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/** Wrong codes in a row before setup stops listening to codes for a while. */
export const WRONG_CODES = 5;
export const LOCKED_MS = 60_000;
// A pairing link this close to expiring is swapped for a new one, so the owner never opens a dead one.
const FRESH_MS = 60_000;

/** Where setup stands, as the page shows it. */
export type Step =
  | { readonly step: "join"; readonly loginUrl: string | null }
  | { readonly step: "confirm"; readonly account: string }
  | { readonly step: "https" }
  /** The box's key expires, in 180 days unless Tailscale is told otherwise, and then nothing reaches Mayfly. */
  | { readonly step: "expiry" }
  | { readonly step: "pair"; readonly url: string | null; readonly keyExpires: boolean; readonly problem?: string }
  /** Mayfly's page, from the link that paired the owner's device, or null when setup started again after that and never showed one. */
  | { readonly step: "done"; readonly host: string; readonly page: string | null };

/** What Tailscale says of the box: not on a tailnet yet, with the link that signs it in once there is one, or on one. */
export type TailnetState =
  | { readonly joined: false; readonly loginUrl: string | null }
  | { readonly joined: true; readonly account: string; readonly host: string; readonly https: boolean; readonly keyExpires: boolean };

export interface Tailnet {
  state(): Promise<TailnetState>;
  /** Starts signing the box in, which gives a link to open. Starting while it's under way changes nothing. */
  join(): Promise<void>;
  /** Signs the box out, as when the tailnet it joined isn't the owner's. */
  leave(): Promise<void>;
}

export interface Mayfly {
  ownerPairing(): Promise<{ readonly url: string; readonly expires: number } | { readonly problem: string }>;
  ownerPaired(): Promise<boolean>;
  /** Whether a code is the owner's recovery code, which this doesn't spend. */
  recoveryWorks(code: string): Promise<boolean>;
}

/** Mayfly's own choice of port for its page, which nothing else on a Pond takes. */
export const PAGE_PORT = 38099;

export type Entry = { readonly token: string } | { readonly refused: "wrong" } | { readonly refused: "locked"; readonly retryIn: number };

export interface SetupFlow {
  /** Whether this is the page that takes the recovery code of a box signed out of its tailnet, not first setup's. */
  readonly recovery: boolean;
  /** Trades the setup code for the token every other request needs. A new token ends the one before. */
  enter(code: string): Promise<Entry>;
  /** Whether a request comes from whoever last brought the code. */
  allows(token: string | undefined): boolean;
  step(): Promise<Step>;
  /** The owner says whether the tailnet the box joined is theirs. If not, the box leaves it and joins again. */
  confirm(yours: boolean): Promise<void>;
  /** The owner goes on with a key that expires. They were told what it costs. */
  keepExpiry(): void;
  /**
   * Whether setup has run its course: the tailnet is the owner's, and a device of theirs has paired. It asks the box, not the
   * page, so setup ends even when the owner's phone has left the page, and it changes nothing.
   */
  finished(): Promise<boolean>;
}

/**
 * First setup, with the code the box made, or, with no code, recovery: a box that fell off its tailnet, whose key expired or whose
 * machine was removed, takes the owner's recovery code, which Mayfly checks, and joins a tailnet again. Recovery pairs nothing:
 * the devices stay paired, and the apps and their data stay.
 */
export function setupFlow(code: string | null, { tailnet, mayfly, now = Date.now }: { readonly tailnet: Tailnet; readonly mayfly: Mayfly; readonly now?: () => number }): SetupFlow {
  const recovery = code === null;
  const expected = code === null ? undefined : hashOf(normal(code));
  let token: string | undefined;
  let wrong = 0;
  let lockedUntil = 0;
  let confirmed: string | undefined;
  let expiryKept = false;
  let pairing: { readonly url: string; readonly expires: number } | undefined;
  return {
    recovery,
    // The right code always works: it is 80 bits, or 125 for a recovery code, so no one finds it by trying, and a lock that shut
    // it out too would let any device on the home network keep the owner from setting up. Wrong codes are what's refused for a while.
    async enter(tried) {
      const right = expected !== undefined ? timingSafeEqual(hashOf(normal(tried)), expected) : await mayfly.recoveryWorks(tried).catch(() => false);
      if (right) {
        wrong = 0;
        lockedUntil = 0;
        token = randomBytes(32).toString("base64url");
        return { token };
      }
      if (now() < lockedUntil) return { refused: "locked", retryIn: lockedUntil - now() };
      wrong += 1;
      if (wrong >= WRONG_CODES) {
        wrong = 0;
        lockedUntil = now() + LOCKED_MS;
      }
      return { refused: "wrong" };
    },
    allows(tried) {
      return token !== undefined && tried !== undefined && timingSafeEqual(hashOf(tried), hashOf(token));
    },
    async step() {
      const net = await tailnet.state();
      if (!net.joined) {
        if (net.loginUrl === null) await tailnet.join();
        return { step: "join", loginUrl: net.loginUrl };
      }
      if (confirmed !== net.account) return { step: "confirm", account: net.account };
      if (!net.https) return { step: "https" };
      if (net.keyExpires && !expiryKept) return { step: "expiry" };
      // Recovery pairs nothing: devices paired before stay paired, so it is done once the box is back on a tailnet that does HTTPS.
      if (recovery) return { step: "done", host: net.host, page: `https://${net.host}:${PAGE_PORT}/` };
      if (await mayfly.ownerPaired()) return { step: "done", host: net.host, page: pageOf(pairing) };
      if (pairing === undefined || pairing.expires - now() < FRESH_MS) {
        const offered = await mayfly.ownerPairing();
        if ("problem" in offered) return { step: "pair", url: null, keyExpires: net.keyExpires, problem: offered.problem };
        pairing = offered;
      }
      return { step: "pair", url: pairing.url, keyExpires: net.keyExpires };
    },
    async confirm(yours) {
      const net = await tailnet.state();
      if (!net.joined) return;
      if (yours) {
        confirmed = net.account;
        return;
      }
      confirmed = undefined;
      expiryKept = false;
      pairing = undefined;
      await tailnet.leave();
    },
    keepExpiry() {
      expiryKept = true;
    },
    async finished() {
      // Nothing to ask Tailscale until the owner has said the tailnet is theirs.
      if (confirmed === undefined) return false;
      const net = await tailnet.state();
      if (!net.joined || net.account !== confirmed || !net.https || (net.keyExpires && !expiryKept)) return false;
      return recovery || mayfly.ownerPaired();
    },
  };
}

/** Mayfly's page: the pairing link without its code, which worked once and is spent. */
function pageOf(pairing: { readonly url: string } | undefined): string | null {
  if (pairing === undefined) return null;
  const page = new URL(pairing.url);
  page.hash = "";
  page.search = "";
  return page.href;
}

/** The code as the owner may type it: in lower case, with spaces or dashes. */
function normal(code: string): string {
  return code.toUpperCase().replaceAll(/[\s-]/g, "");
}

function hashOf(text: string): Buffer {
  return createHash("sha256").update(text).digest();
}
