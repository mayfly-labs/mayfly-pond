// Opens the Pond's page on the home network again when a Pond that finished setup has been signed out of Tailscale for a while,
// which is what a key expiring or the machine being removed from the tailnet does: nothing reaches Mayfly then, and the page takes
// the owner's recovery code and joins the box to a tailnet again. Root runs it. It closes the page once the Pond is back.
// Without it the only way back in is to set the Pond up from nothing. See "Getting back in" in docs/design.md.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import { AFTER_MS, decide, FLAG, type Seen } from "./recovery-rules.mts";
import type { Status } from "./tailnet.mts";

const run = promisify(execFile);

const DONE = "/var/lib/pond/setup-done";
const EVERY_MS = 10_000;

/** What Tailscale says of the box, or nothing when it doesn't say. */
async function statusOfTailscale(): Promise<Status | undefined> {
  const { stdout } = await run("tailscale", ["status", "--json"], { timeout: 10_000 }).catch((error: { stdout?: string }) => ({ stdout: error.stdout ?? "" }));
  try {
    return stdout === "" ? undefined : (JSON.parse(stdout) as Status);
  } catch {
    return undefined;
  }
}

async function keepWatching(): Promise<void> {
  const afterMs = Number(process.env.POND_RECOVERY_AFTER_S ?? AFTER_MS / 1000) * 1000;
  let seen: Seen = { signedOutSince: null };
  for (;;) {
    const decision = decide(await statusOfTailscale(), existsSync(DONE), seen, Date.now(), afterMs);
    seen = decision.seen;
    const opened = existsSync(FLAG);
    if (decision.open && !opened) {
      await mkdir("/run/pond", { recursive: true });
      // The flag first: Avahi, which pond.local needs, starts only while it is there.
      await writeFile(FLAG, "");
      await run("systemctl", ["start", "--no-block", "pond-recovery.service"]).catch((error: unknown) => console.error(`recovery-watch: ${String(error)}`));
      console.log("Signed out of Tailscale: the page is open on the home network for the recovery code");
    } else if (!decision.open && opened) {
      await run("systemctl", ["stop", "pond-recovery.service"]).catch(() => undefined);
      await rm(FLAG, { force: true });
      console.log("Back on a tailnet, or setup begins again: the page is closed");
    }
    await new Promise((resolve) => setTimeout(resolve, EVERY_MS));
  }
}

await keepWatching();
