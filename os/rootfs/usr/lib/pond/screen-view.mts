// What the screen of a VM, or a Pi with one, shows above its login prompt, which no account on a Pond can use: Mayfly's logo
// with a QR code beside it, then before setup, where to set the Pond up once a phone could open it, and after it, where Mayfly
// is and how each part of the Pond is doing. screen.mts gathers what it shows.
import { networkInterfaces } from "node:os";
import { tailnetState, type Status as TailscaleStatus } from "./tailnet.mts";

/** How a part of the Pond is doing: well, on its way, or not, as its light shows. */
export type Light = "ok" | "wait" | "bad";

export interface Check {
  readonly name: string;
  readonly light: Light;
  readonly text: string;
}

/**
 * What the screen shows: what setup waits on, the home network or its page, where to set the Pond up, or where Mayfly is and how
 * each part of the Pond is doing. The setup code only once a phone on the home network could open the page it leads to.
 */
export type View =
  | { readonly setup: true; readonly waiting: "network" | "page" }
  | { readonly setup: true; readonly waiting: false; readonly url: string; readonly lanUrl: string; readonly qr: string }
  | {
      readonly setup: false;
      readonly page: string | null;
      readonly qr: string | null;
      readonly checks: readonly Check[];
      readonly lan: string | null;
      /** The Pond is signed out of its tailnet and its page is open on the home network again, for the recovery code. */
      readonly recovery?: { readonly url: string; readonly lanUrl: string };
    };

const ESC = "\x1b";
const RESET = `${ESC}[0m`;
// Clears what agetty printed from /etc/issue before this, and starts at the top.
const CLEAR = `${ESC}[2J${ESC}[H`;
// What fits an 80-column screen beside the logo, which is 40 wide.
const LOGO_COLUMNS = 40;
const GAP = "  ";
// A shape for each as well as a colour, for whoever can't tell the colours apart.
const LIGHTS: Readonly<Record<Light, string>> = { ok: `${ESC}[38;2;74;222;128m✓${RESET}`, wait: `${ESC}[38;2;251;191;36m!${RESET}`, bad: `${ESC}[38;2;248;113;113m✗${RESET}` };
const QUIET = `${ESC}[38;2;160;160;170m`;
const BOLD = `${ESC}[1m`;

/** The screen, from the top: the logo with the QR code beside it, then the words. */
export function screen(view: View, logo: readonly string[]): string {
  const qr = !view.setup ? view.qr : view.waiting === false ? view.qr : null;
  const onHomeNetwork = view.setup || view.recovery !== undefined;
  const right = qr === null ? [] : [...lines(qr), `${QUIET}Scan with a phone on ${onHomeNetwork ? "this network" : "your tailnet"}${RESET}`];
  const top = beside(logo, LOGO_COLUMNS, right);
  const words = !view.setup ? statusWords(view) : view.waiting === false ? setupWords(view) : waitingWords(view.waiting);
  return `${CLEAR}${[...top, "", ...words].join("\n")}\n\n`;
}

function setupWords({ url, lanUrl }: Extract<View, { waiting: false }>): string[] {
  return [
    `${BOLD}Set up this Pond.${RESET} Scan the code, or open:`,
    "",
    `    ${url}`,
    "",
    `${QUIET}If pond.local doesn't open:${RESET}`,
    "",
    `    ${lanUrl}`,
  ];
}

// The Pond has no address on the home network, or has one and its setup page is starting.
function waitingWords(on: "network" | "page"): string[] {
  if (on === "page") return [`${BOLD}Starting the setup page…${RESET} Its code shows here soon.`];
  return [
    `${BOLD}Waiting for the home network…${RESET}`,
    "",
    `${QUIET}Still waiting? Check the network cable. In VirtualBox or VMware, set the adapter${RESET}`,
    `${QUIET}to Bridged, on the Wi-Fi or Ethernet your computer uses.${RESET}`,
  ];
}

function statusWords({ page, checks, lan, recovery }: Extract<View, { setup: false }>): string[] {
  const width = Math.max(...checks.map((check) => check.name.length));
  return [
    ...(page === null ? [] : [`${BOLD}Mayfly${RESET} is at ${page}`, ""]),
    ...(recovery === undefined ? [] : recoveryWords(recovery)),
    ...checks.map(({ name, light, text }) => `${LIGHTS[light]} ${name.padEnd(width)}  ${text}`),
    ...(lan === null || recovery !== undefined ? [] : ["", `${QUIET}Home network: ${lan}. Nothing answers there.${RESET}`]),
  ];
}

// The Pond lost its tailnet, so nothing reaches Mayfly, and the owner's recovery code is the way back.
function recoveryWords({ url, lanUrl }: { readonly url: string; readonly lanUrl: string }): string[] {
  return [
    `${BOLD}Bring this Pond back to your tailnet.${RESET} Scan the code, or open:`,
    "",
    `    ${url}`,
    "",
    `${QUIET}If pond.local doesn't open:${RESET}`,
    "",
    `    ${lanUrl}`,
    "",
    "Then type your recovery code. Your apps and data stay.",
    "",
  ];
}

/** The first columns of each line of the welcome's art, its escapes kept, so the logo stands without the name beside it. */
export function logoOf(welcome: string, columns = LOGO_COLUMNS): string[] {
  return lines(welcome).map((line) => {
    let shown = 0;
    let kept = "";
    for (const [, escape, character] of line.matchAll(/(\x1b\[[0-9;]*m)|([^\x1b])/gu)) {
      if (escape !== undefined) kept += escape;
      else if (shown < columns) {
        kept += character;
        shown += 1;
      }
    }
    return `${kept}${" ".repeat(Math.max(0, columns - shown))}${RESET}`;
  });
}

/** Two blocks side by side, the right one's lines next to the left's, a row lower so they sit level with the logo's art. */
function beside(left: readonly string[], leftColumns: number, right: readonly string[]): string[] {
  const rows = Math.max(left.length, right.length + 1);
  return Array.from({ length: rows }, (_, row) => {
    const start = left[row] ?? " ".repeat(leftColumns);
    const end = right[row - 1];
    return end === undefined ? start : `${start}${GAP}${end}`;
  });
}

function lines(text: string): string[] {
  return text.replace(/\n+$/, "").split("\n");
}

const DAY = 24 * 60 * 60 * 1000;
// A key this close to expiring is no longer something to get to one day.
const KEY_SOON_DAYS = 14;

/** How Tailscale is doing, from `tailscale status --json`, and whether the Pond's key is going to expire. */
export function tailscaleCheck(status: TailscaleStatus, now = Date.now()): Check {
  const state = tailnetState(status);
  if (state.joined) {
    // The host alone: the owner's account is theirs, not the screen's.
    if (!state.keyExpires) return { name: "Tailscale", light: "ok", text: `Connected as ${state.host}.` };
    const days = Math.max(1, Math.ceil((Date.parse(status.Self?.KeyExpiry ?? "") - now) / DAY));
    const when = Number.isNaN(days) ? "Key expires." : `Key expires in ${days} ${days === 1 ? "day" : "days"}.`;
    return { name: "Tailscale", light: days <= KEY_SOON_DAYS ? "bad" : "wait", text: `${when} Turn expiry off in Machines.` };
  }
  if (status.BackendState === "NeedsLogin") return { name: "Tailscale", light: "bad", text: "Signed out. Nobody can reach Mayfly." };
  return { name: "Tailscale", light: "wait", text: "Starting…" };
}

interface BackupEnded {
  readonly at?: unknown;
  readonly problem?: unknown;
}

// Backups run every night, so two days with none means a night was missed.
const BACKUP_OLD = 2 * DAY;

/**
 * How the backups are doing, from the file Mayfly writes when one ends: when, and what went wrong, if anything. Null where there
 * is no file: none has ended since backups were set up, or they never were. Only the time and whether it went wrong are read, and
 * what went wrong stays in Mayfly's Settings: nothing else in the file reaches the screen.
 */
export function backupCheck(contents: string | null, timezone: string, now = Date.now()): Check {
  const check = (light: Light, text: string): Check => ({ name: "Backups", light, text });
  if (contents === null) return check("wait", "None yet. Set them up in Mayfly's Settings.");
  let last: BackupEnded | null = null;
  try {
    last = JSON.parse(contents) as BackupEnded | null;
  } catch {
    // Said below, as any file that isn't what Mayfly writes is.
  }
  const at = last?.at;
  if (typeof at !== "number" || Number.isNaN(new Date(at).getTime())) return check("wait", "Can't tell how the last one went.");
  if (last?.problem !== null) return check("bad", "The last one failed. See Mayfly's Settings.");
  if (now - at > BACKUP_OLD) return check("wait", `None since ${day(at, timezone)}.`);
  return check("ok", `Last done ${day(at, timezone)}.`);
}

/** The date at a time, as 2026-12-02, where the Pond's owner is, or in UTC where that zone is unknown. */
function day(at: number, timezone: string): string {
  const format = (timeZone: string) => new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(at);
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = format(timezone);
  } catch {
    parts = format("UTC");
  }
  const part = (type: string) => parts.find((found) => found.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/** How this boot's health check went, from systemd's word on greenboot's unit. */
export function healthCheck(activeState: string): Check {
  if (activeState === "active") return { name: "Health", light: "ok", text: "This boot passed." };
  if (activeState === "failed") return { name: "Health", light: "bad", text: "This boot failed." };
  return { name: "Health", light: "wait", text: "Checking this boot…" };
}

/** The fields of `bootc status --format=json` the screen reads. */
export interface BootcStatus {
  readonly status?: {
    readonly booted?: { readonly image?: { readonly image?: { readonly image?: string }; readonly imageDigest?: string; readonly timestamp?: string | null } } | null;
    readonly staged?: { readonly image?: { readonly imageDigest?: string } } | null;
  };
}

/**
 * Which channel the Pond follows, when the image it runs was built, and whether an update waits to be switched to. Not bootc's
 * version, which is the version of Fedora's image the Pond's is built on. `lastLook` is how systemd says the last look for an
 * update ended: "success", or why it failed. Not "up to date" when the Pond can't tell, or its last look found nothing out.
 */
export function updatesCheck(bootc: BootcStatus, switchesAt: string | null, lastLook = "success", stagedFailed = false): Check {
  const booted = bootc.status?.booted?.image;
  const channel = booted?.image?.image?.split(":").at(-1) ?? "";
  const built = booted?.timestamp?.slice(0, 10);
  const running = [channel, built === undefined ? "" : `built ${built}`].filter((part) => part !== "").join(", ");
  const first = running === "" ? "" : `${running}. `;
  if (bootc.status?.staged && stagedFailed) return { name: "Updates", light: "wait", text: `${first}Skipping an update that failed here.` };
  if (bootc.status?.staged) return { name: "Updates", light: "wait", text: `${first}An update waits${switchesAt === null ? "" : ` for ${switchesAt}`}.` };
  if (running === "") return { name: "Updates", light: "wait", text: "Checking which image this is…" };
  if (lastLook !== "success") return { name: "Updates", light: "wait", text: `${first}Last check failed. It tries again.` };
  return { name: "Updates", light: "ok", text: `${running}.` };
}

/** The time of day a timer next goes off, with its zone, from systemd's way of saying it: "Wed 2026-12-02 03:00:00 UTC". */
export function timeOfDay(next: string): string | null {
  const [, time, zone] = /\b(\d{2}:\d{2}):\d{2}(?: (\S+))?/.exec(next) ?? [];
  return time === undefined ? null : zone === undefined ? time : `${time} ${zone}`;
}

/** How much room the apps and their records have. */
export function diskCheck(free: number, total: number): Check {
  const light: Light = free < total * 0.05 ? "bad" : free < total * 0.15 ? "wait" : "ok";
  return { name: "Disk", light, text: `${size(free)} free of ${size(total)}.` };
}

function size(bytes: number): string {
  const gigabytes = bytes / 1e9;
  return gigabytes >= 10 ? `${Math.round(gigabytes)} GB` : `${gigabytes.toFixed(1)} GB`;
}

/** The box's address on the home network: the first IPv4 address that isn't loopback or Tailscale's. */
export function homeAddress(interfaces = networkInterfaces()): string | null {
  for (const [name, addresses] of Object.entries(interfaces)) {
    if (name.startsWith("tailscale")) continue;
    const found = addresses?.find((address) => address.family === "IPv4" && !address.internal);
    if (found !== undefined) return found.address;
  }
  return null;
}
