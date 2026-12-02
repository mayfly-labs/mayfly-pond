// What the Pond's installer offers, shows and runs, as its USB stick's screen and keyboard take someone through it:
// installer.mts does the reading and the running. Installing erases a disk, so what is offered is narrow, and nothing is
// written until a disk is chosen and the word below typed.

/** Where an installed Pond looks for its updates, as one made from the appliance's disk does. */
export const UPDATES = "ghcr.io/mayfly-labs/pond:stable";
// A word whose letters sit on the same keys of QWERTY, QWERTZ and AZERTY keyboards, since the stick reads them as a US one.
export const WORD = "delete";
// A home folder whose containers policy the copy of the running image is held to, in place of the Pond's: bootc hands the
// image over through a folder on the stick itself, which the Pond's policy, rightly, takes nothing from.
export const COPY_HOME = "/usr/lib/pond/install-home";
// Room for the system, an update beside it, and apps. A disk sold as 32 GB holds a little less.
const SMALLEST = 30e9;

export interface Disk {
  readonly path: string;
  readonly size: number;
  readonly model: string;
  /** What is on it now, for its owner to know it by. */
  readonly holds: string;
}

interface Block {
  readonly name?: string;
  readonly path?: string;
  readonly size?: number | string;
  readonly model?: string | null;
  readonly tran?: string | null;
  readonly rm?: boolean | string;
  readonly ro?: boolean | string;
  readonly type?: string;
  readonly fstype?: string | null;
  readonly mountpoints?: readonly (string | null)[] | null;
  readonly children?: readonly Block[];
}

const yes = (flag: boolean | string | undefined): boolean => flag === true || flag === "1";
const within = (block: Block): readonly Block[] => [block, ...(block.children ?? []).flatMap(within)];

/**
 * The disks a Pond may be installed onto, from `lsblk --json --bytes` with the columns of LSBLK: whole disks inside the
 * computer, big enough, and with nothing of theirs in use. A USB or removable disk is never offered, so the stick itself and a
 * drive of backups left plugged in are safe whatever is typed.
 */
export function offered(lsblk: string): Disk[] {
  const { blockdevices } = JSON.parse(lsblk) as { blockdevices?: readonly Block[] };
  return (blockdevices ?? [])
    .filter((disk) => disk.type === "disk" && typeof disk.path === "string" && !/^\/dev\/(zram|ram|nbd)/.test(disk.path))
    .filter((disk) => !yes(disk.ro) && !yes(disk.rm) && disk.tran !== "usb" && Number(disk.size) >= SMALLEST)
    .filter((disk) => within(disk).every((part) => (part.mountpoints ?? []).every((at) => at === null)))
    .map((disk) => ({ path: disk.path as string, size: Number(disk.size), model: printable(disk.model ?? "") || "disk", holds: holds(disk) }))
    .sort((a, b) => a.path.localeCompare(b.path));
}

export const LSBLK = ["--json", "--bytes", "--output", "NAME,PATH,SIZE,MODEL,TRAN,RM,RO,TYPE,FSTYPE,MOUNTPOINTS"] as const;

// A disk names itself, and what it says goes on the screen: nothing in it may move the cursor or redraw what was asked.
const printable = (text: string): string => text.replace(/[^\x20-\x7e]/g, "").trim().slice(0, 40);

function holds(disk: Block): string {
  const parts = within(disk).slice(1);
  if (parts.length === 0) return disk.fstype ? "holds files" : "looks empty";
  const count = (disk.children ?? []).length;
  const partitions = `${count} partition${count === 1 ? "" : "s"}`;
  return parts.some((part) => part.fstype === "ntfs" || part.fstype === "BitLocker") ? `${partitions}, with Windows file systems` : partitions;
}

export const sizeText = (bytes: number): string => (bytes >= 1e12 ? `${Number((bytes / 1e12).toFixed(1))} TB` : `${Math.round(bytes / 1e9)} GB`);

/** A disk by its size and the name it gives itself, and under it by its name here and what is on it, as two lines. */
export const described = ({ path, size, model, holds: on }: Disk): readonly [string, string] => [`${sizeText(size)}  ${model}`, `${path.replace("/dev/", "")}: ${on}`];

/** The disk a number typed at the list picks, if it picks one. */
export const chosen = (answer: string, disks: readonly Disk[]): Disk | undefined => (/^\s*[1-9][0-9]?\s*$/.test(answer) ? disks[Number(answer) - 1] : undefined);

export const confirmed = (answer: string): boolean => answer.trim().toLowerCase() === WORD;

/** Whether what is at a disk's path now is the disk that was chosen: one swapped meanwhile is chosen anew. */
export const sameDisk = (a: Disk, b: Disk): boolean => a.path === b.path && a.size === b.size && a.model === b.model;

export interface Step {
  readonly says: string;
  readonly command: string;
  readonly args: readonly string[];
  /** What the step has in its environment besides the installer's own. */
  readonly env?: Readonly<Record<string, string>>;
  /** One that may find nothing to do, and fail for it. */
  readonly mayFail?: boolean;
}

/**
 * How the Pond on the stick installs itself onto a disk: it hands its own image to Podman, and runs `bootc install` from it,
 * as vm/disk.sh does, holding the installed Pond to signed updates. Nothing is fetched, so it needs no network. Without
 * `--generic-image`, the computer's firmware is told to boot the disk.
 */
export function steps(disk: string): readonly Step[] {
  return [
    // Volumes of an earlier Linux, started by the boot, would hold the disk busy.
    { says: "Letting go of what is on the disk", command: "vgchange", args: ["--activate", "n"], mayFail: true },
    { says: "Getting the Pond ready", command: "bootc", args: ["image", "copy-to-storage"], env: { HOME: COPY_HOME } },
    {
      says: "Writing the Pond to the disk",
      command: "podman",
      args: [
        "run", "--rm", "--privileged", "--pid=host", "--network=none", "--security-opt", "label=type:unconfined_t",
        "--volume", "/dev:/dev", "--volume", "/var/lib/containers:/var/lib/containers", "localhost/bootc",
        "bootc", "install", "to-disk", "--wipe", "--karg", "console=ttyS0", "--karg", "console=tty0",
        "--enforce-container-sigpolicy", "--target-imgref", UPDATES, disk,
      ],
    },
  ];
}

const CLEAR = "\x1b[2J\x1b[H";
const page = (...lines: readonly string[]): string => `${CLEAR}${["", "  Install the Pond", "", ...lines.map((line) => (line === "" ? "" : `  ${line}`)), ""].join("\n")}\n`;

export const screens = {
  disks: (disks: readonly Disk[]): string =>
    disks.length === 0
      ? page("There is no disk here to install onto.", "", "The Pond goes onto a disk inside this computer, of 32 GB or more.", "A USB disk is never offered.", "", "Press Enter to look again, or type p and Enter to power off.")
      : page("The disks inside this computer:", "", ...disks.flatMap((disk, at) => [`${at + 1}.  ${described(disk)[0]}`, `    ${described(disk)[1]}`]), "", "Type a disk's number and Enter, or p and Enter to power off."),
  confirm: (disk: Disk): string =>
    page("EVERYTHING on this disk will be erased, for good:", "", ...described(disk), "", `Type ${WORD} and Enter to erase it and install the Pond.`, "Press Enter alone to go back."),
  working: (disk: Disk): string => page("Installing onto:", "", ...described(disk), "", "This takes a few minutes. Leave the stick in and the computer on."),
  done: (): string => page("The Pond is installed.", "", "Take the USB stick out, then press Enter to restart.", "The screen will show how to set your Pond up."),
  failed: (said: readonly string[]): string => page("The install didn't finish. The disk may be half written.", "", ...said.map((line) => line.slice(0, 76)), "", "Press Enter to start again."),
  notUefi: (): string => page("This computer started the stick the old way, as BIOS.", "", "In its firmware settings, turn on UEFI boot and turn off legacy (CSM) boot,", "then start the stick again.", "", "Press Enter to power off."),
};
