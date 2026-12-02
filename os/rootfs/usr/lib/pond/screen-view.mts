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
const LIGHTS: Readonly<Record<Light, string>> = { ok: `${ESC}[38;2;74;222;128m●${RESET}`, wait: `${ESC}[38;2;251;191;36m●${RESET}`, bad: `${ESC}[38;2;248;113;113m●${RESET}` };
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
    `${BOLD}Set up this Pond${RESET} from a phone on the same network: scan the code, or open`,
    "",
    `    ${url}`,
    "",
    `${QUIET}or, if pond.local doesn't open,${RESET}`,
    "",
    `    ${lanUrl}`,
  ];
}

// The Pond has no address on the home network, or has one and its setup page is starting.
function waitingWords(on: "network" | "page"): string[] {
  if (on === "page") return [`${BOLD}Starting the setup page${RESET}, which shows here with its code once it answers`];
  return [
    `${BOLD}Waiting for the home network${RESET}, then this shows where to set the Pond up`,
    "",
    `${QUIET}If this stays, check the Pond's network cable. In VirtualBox or VMware, set its${RESET}`,
    `${QUIET}network adapter to Bridged, to the Wi-Fi or Ethernet your computer uses.${RESET}`,
  ];
}

function statusWords({ page, checks, lan, recovery }: Extract<View, { setup: false }>): string[] {
  const width = Math.max(...checks.map((check) => check.name.length));
  return [
    ...(page === null ? [] : [`${BOLD}Mayfly${RESET} is at ${page}`, ""]),
    ...(recovery === undefined ? [] : recoveryWords(recovery)),
    ...checks.map(({ name, light, text }) => `${LIGHTS[light]} ${name.padEnd(width)}  ${text}`),
    ...(lan === null || recovery !== undefined ? [] : ["", `${QUIET}On your home network at ${lan}, where nothing answers${RESET}`]),
  ];
}

// The Pond lost its tailnet, so nothing reaches Mayfly, and the owner's recovery code is the way back.
function recoveryWords({ url, lanUrl }: { readonly url: string; readonly lanUrl: string }): string[] {
  return [
    `${BOLD}Bring this Pond back to your tailnet${RESET} from a phone on this network:`,
    "scan the code, or open",
    "",
    `    ${url}`,
    "",
    `${QUIET}or, if pond.local doesn't open,${RESET}`,
    "",
    `    ${lanUrl}`,
    "",
    "and type the recovery code Mayfly showed once, after your phone paired.",
    "Your apps and their data stay.",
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

/** How Tailscale is doing, from `tailscale status --json`. */
export function tailscaleCheck(status: TailscaleStatus): Check {
  const state = tailnetState(status);
  // The host alone: the owner's account is theirs, not the screen's.
  if (state.joined) return { name: "Tailscale", light: "ok", text: `on your tailnet as ${state.host}` };
  if (status.BackendState === "NeedsLogin") return { name: "Tailscale", light: "bad", text: "signed out, so no one reaches Mayfly" };
  return { name: "Tailscale", light: "wait", text: "starting" };
}

/** How this boot's health check went, from systemd's word on greenboot's unit. */
export function healthCheck(activeState: string): Check {
  if (activeState === "active") return { name: "Health", light: "ok", text: "this boot passed its check" };
  if (activeState === "failed") return { name: "Health", light: "bad", text: "this boot failed its check" };
  return { name: "Health", light: "wait", text: "checking this boot" };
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
  if (bootc.status?.staged && stagedFailed) return { name: "Updates", light: "wait", text: `${running} · skipping an update that failed on this Pond before` };
  if (bootc.status?.staged) return { name: "Updates", light: "wait", text: `${running} · an update waits${switchesAt === null ? "" : ` for ${switchesAt}`}` };
  if (running === "") return { name: "Updates", light: "wait", text: "waiting to hear what image this is" };
  if (lastLook !== "success") return { name: "Updates", light: "wait", text: `${running} · the last look for an update failed, so it tries again` };
  return { name: "Updates", light: "ok", text: running };
}

/** The time of day a timer next goes off, with its zone, from systemd's way of saying it: "Wed 2026-12-02 03:00:00 UTC". */
export function timeOfDay(next: string): string | null {
  const [, time, zone] = /\b(\d{2}:\d{2}):\d{2}(?: (\S+))?/.exec(next) ?? [];
  return time === undefined ? null : zone === undefined ? time : `${time} ${zone}`;
}

/** How much room the apps and their records have. */
export function diskCheck(free: number, total: number): Check {
  const light: Light = free < total * 0.05 ? "bad" : free < total * 0.15 ? "wait" : "ok";
  return { name: "Disk", light, text: `${size(free)} free of ${size(total)}` };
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
