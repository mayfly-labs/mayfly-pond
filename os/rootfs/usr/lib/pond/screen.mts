// Shows the Pond on its screen, above the console's login prompt: Mayfly's logo and what screen-view.mts makes of how the Pond
// is doing, drawn again whenever that changes. Root runs it, as it reads what only root may: the setup code, Mayfly's socket
// and the update the Pond waits on. It writes the screen where the console's agetty reads it, /etc/issue.d, which agetty prints
// as it is, colours included, under kmscon, and has agetty print it again. It shows no secret but the setup code, which works
// only before setup, from the home network.
import { execFile } from "node:child_process";
import { constants, existsSync } from "node:fs";
import { mkdir, open, readFile, rename, statfs, writeFile } from "node:fs/promises";
import { request, type RequestOptions } from "node:http";
import { promisify } from "node:util";
import { backupCheck, diskCheck, healthCheck, homeAddress, logoOf, screen, tailscaleCheck, timeOfDay, updatesCheck, type BootcStatus, type Check, type View } from "./screen-view.mts";
import { FLAG } from "./recovery-rules.mts";
import { PAGE_PORT } from "./setup-flow.mts";
import { fingerprintsOf, shellStatus } from "./shell-rules.mts";
import { statusToWrite, type PondStatus } from "./status.mts";
import { tailnetState, type Status as TailscaleStatus } from "./tailnet.mts";
import { parseFailed, stagedHasFailed } from "./update-guard.mts";

const run = promisify(execFile);

// Where things are on the box.
const CODE = "/var/lib/pond/setup-code";
const DONE = "/var/lib/pond/setup-done";
const FAILED = "/var/lib/pond/failed-images";
// Made while the page is open for the recovery code, by recovery-watch.mts.
const RECOVERY = FLAG;
const ISSUE = "/etc/issue.d/pond.issue";
// What Mayfly reads of how the Pond is doing: the same lights as the screen, and the owner's shell. No secret is in it.
const STATUS = "/run/pond/status.json";
const SHELL_KEYS = "/var/lib/pond/shell/authorized_keys";
const WELCOME = "/usr/lib/pond/welcome.ans";
// What Mayfly writes in its own folder when a backup ends.
const BACKUP = "/var/home/mayfly/.local/state/mayfly/backup-status.json";
const BACKUP_MOST = 4096;
const EVERY_MS = 10_000;

/** Reads how the Pond is doing now, for the screen and for Mayfly. Each part that doesn't answer in time counts as on its way. */
async function view(): Promise<{ readonly view: View; readonly status: PondStatus | null }> {
  const lan = homeAddress();
  if (!existsSync(DONE)) {
    if (lan === null) return { view: { setup: true, waiting: "network" }, status: null };
    // Up, as the Pond reaches it itself, with the firewall open to it: a phone on the home network reaches it at the address.
    if (!(await answers({ host: "127.0.0.1", port: 80, path: "/" }))) return { view: { setup: true, waiting: "page" }, status: null };
    const code = (await readFile(CODE, "utf8")).trim();
    const url = `http://pond.local/#${code}`;
    return { view: { setup: true, waiting: false, url, lanUrl: `http://${lan}/#${code}`, qr: await qr(url) }, status: null };
  }
  const status = JSON.parse((await output("tailscale", ["status", "--json"])) || "{}") as TailscaleStatus;
  const tailnet = tailnetState(status);
  const page = tailnet.joined ? `https://${tailnet.host}:${PAGE_PORT}/` : null;
  const answering = await mayflyAnswers();
  const disk = await statfs("/var");
  const bootc = JSON.parse((await output("bootc", ["status", "--format=json"])) || "{}") as BootcStatus;
  const timezone = (await output("timedatectl", ["show", "--property=Timezone", "--value"])).trim();
  const checks: Check[] = [
    tailscaleCheck(status),
    answering ? { name: "Mayfly", light: "ok", text: "Answering." } : { name: "Mayfly", light: "bad", text: "Not answering yet." },
    healthCheck((await output("systemctl", ["show", "--property=ActiveState", "--value", "greenboot-healthcheck.service"])).trim()),
    updatesCheck(
      bootc,
      timeOfDay(await output("systemctl", ["show", "--property=NextElapseUSecRealtime", "--value", "pond-update-apply.timer"])),
      (await output("systemctl", ["show", "--property=Result", "--value", "pond-update-download.service"])).trim() || "success",
      stagedHasFailed(bootc, await failedImages()),
    ),
    backupCheck(await lastBackup(), timezone),
    diskCheck(disk.bavail * disk.bsize, disk.blocks * disk.bsize),
  ];
  const pond = statusToWrite({
    at: Date.now(),
    host: tailnet.joined ? tailnet.host : null,
    checks,
    shell: shellStatus(fingerprintsOf(await output("ssh-keygen", ["-l", "-f", SHELL_KEYS])), (await output("systemctl", ["is-active", "pond-shell.service"])).trim() === "active", tailnet.joined ? tailnet.host : null),
    timezone,
  });
  // Signed out of its tailnet, the Pond opens its page on the home network again, for the recovery code: it shows where, once a
  // phone could open it, as before setup. No code is in the address: the owner has it.
  if (existsSync(RECOVERY) && lan !== null && (await answers({ host: "127.0.0.1", port: 80, path: "/" }))) {
    const url = "http://pond.local/";
    return { view: { setup: false, page, qr: await qr(url), checks, lan, recovery: { url, lanUrl: `http://${lan}/` } }, status: pond };
  }
  return { view: { setup: false, page, qr: page === null ? null : await qr(page), checks, lan }, status: pond };
}

/** Leaves how the Pond is doing where Mayfly reads it, whole or not at all. */
async function writeStatus(status: PondStatus): Promise<void> {
  await mkdir("/run/pond", { recursive: true, mode: 0o755 });
  await writeFile(`${STATUS}.part`, JSON.stringify(status), { mode: 0o644 });
  await rename(`${STATUS}.part`, STATUS);
}

/**
 * What Mayfly last wrote of a backup, or null where it has written nothing. The file is in a folder that is Mayfly's, and root
 * reads it, so a link, anything but a file and a file too big for what it says are read as nothing it can tell from.
 */
async function lastBackup(): Promise<string | null> {
  try {
    const file = await open(BACKUP, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const found = await file.stat();
      return found.isFile() && found.size <= BACKUP_MOST ? await file.readFile("utf8") : "";
    } finally {
      await file.close();
    }
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT" ? null : "";
  }
}

/** The images that failed their health check on this Pond, which it never switches to again. */
async function failedImages(): Promise<string[]> {
  return readFile(FAILED, "utf8").then(parseFailed, () => []);
}

// In half blocks, light on the console's dark, with a margin of two modules. Medium error correction, for a camera.
async function qr(text: string): Promise<string> {
  return output("qrencode", ["--type=UTF8", "--margin=2", "--level=M", text]);
}

async function output(command: string, args: readonly string[]): Promise<string> {
  const { stdout } = await run(command, [...args], { timeout: 10_000 }).catch((error: { stdout?: string }) => ({ stdout: error.stdout ?? "" }));
  return stdout;
}

async function mayflyAnswers(): Promise<boolean> {
  const uid = (await output("id", ["--user", "mayfly"])).trim();
  return answers({ socketPath: `/run/user/${uid}/mayfly/control.sock`, path: "/healthz" });
}

/** Whether a page answers, all well, within a few seconds. */
function answers(where: RequestOptions): Promise<boolean> {
  return new Promise((resolve) => {
    const asked = request({ ...where, timeout: 5000 }, (response) => {
      response.resume();
      resolve(response.statusCode === 200);
    });
    asked.on("timeout", () => asked.destroy(new Error("No answer")));
    asked.on("error", () => resolve(false));
    asked.end();
  });
}

/** Draws the screen again whenever what it shows changes, and has the console's agetty print it again. */
async function keepShowing(): Promise<void> {
  const logo = logoOf(await readFile(WELCOME, "utf8"));
  let shown: string | undefined;
  for (;;) {
    // Nothing new when it can't tell, rather than the screen before, which may be setup's, code and all.
    const seen = await view().then((current) => current, () => undefined);
    const now = seen === undefined ? undefined : screen(seen.view, logo);
    if (seen?.status != null) await writeStatus(seen.status).catch((error: unknown) => console.error(`status: ${String(error)}`));
    // Setup takes its screen away once it's done, and the code with it.
    if (now !== undefined && (now !== shown || !existsSync(ISSUE))) {
      await writeFile(ISSUE, now, { mode: 0o644 });
      await output("agetty", ["--reload"]);
      shown = now;
    }
    await new Promise((resolve) => setTimeout(resolve, EVERY_MS));
  }
}

await keepShowing();
