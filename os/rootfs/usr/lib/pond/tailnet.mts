// The box's tailnet, through Tailscale's CLI, which mayfly may use as Tailscale's operator.
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { promisify } from "node:util";
import type { Tailnet, TailnetState } from "./setup-flow.mts";

const run = promisify(execFile);
// The name the box asks for on the tailnet, which its owner sees in Tailscale and in its address.
const NAME = "pond";

/** The fields of `tailscale status --json` setup reads. Tailscale warns its format may change, so nothing else is relied on. */
export interface Status {
  readonly BackendState?: string;
  readonly AuthURL?: string;
  readonly Self?: { readonly DNSName?: string; readonly UserID?: number; readonly KeyExpiry?: string };
  readonly User?: Readonly<Record<string, { readonly LoginName?: string }>> | null;
  readonly CertDomains?: readonly string[] | null;
}

export function tailnetState(status: Status): TailnetState {
  if (status.BackendState !== "Running") return { joined: false, loginUrl: status.AuthURL || null };
  const host = (status.Self?.DNSName ?? "").replace(/\.$/, "");
  const account = status.User?.[String(status.Self?.UserID)]?.LoginName ?? "";
  return { joined: true, account, host, https: host !== "" && (status.CertDomains ?? []).includes(host), keyExpires: expires(status.Self?.KeyExpiry) };
}

// A key with no expiry has no date, or Go's zero time, which setup must not take for one: it would wait for nothing.
function expires(date: string | undefined): boolean {
  return date !== undefined && date !== "" && !date.startsWith("0001-");
}

export function tailscale(cli = "tailscale"): Tailnet {
  let signingIn: ChildProcess | undefined;
  return {
    async state() {
      const { stdout } = await run(cli, ["status", "--json"], { timeout: 10_000 }).catch((error: { stdout?: string }) => ({ stdout: error.stdout ?? "{}" }));
      return tailnetState(JSON.parse(stdout || "{}") as Status);
    },
    async join() {
      if (signingIn !== undefined) return;
      // It waits until the owner signs in, and names every setting it keeps, as Tailscale asks of `up`.
      signingIn = spawn(cli, ["up", `--hostname=${NAME}`, "--operator=mayfly"], { stdio: "ignore" });
      signingIn.once("exit", () => (signingIn = undefined));
    },
    async leave() {
      signingIn?.kill();
      await run(cli, ["logout"], { timeout: 30_000 });
    },
  };
}
