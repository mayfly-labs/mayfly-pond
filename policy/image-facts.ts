// Collects what policy/image.rego checks: the image's config and size, every file with its mode, owner and link target,
// the packages it adds to its base and takes from it, and the text of the files that decide how the box behaves.
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

interface FileFact {
  readonly path: string;
  readonly mode: number;
  readonly uid: number;
  readonly gid: number;
  readonly type: string;
  /** Where a link points. */
  readonly target?: string;
}

const TYPES: Readonly<Record<string, string>> = { "-": "file", d: "directory", l: "symlink", h: "hardlink" };

// The files the policy reads, and the folders it reads every file of.
const TEXTS = ["etc/passwd", "etc/shadow", "etc/selinux/config", "etc/firewalld/firewalld.conf", "etc/subuid", "etc/subgid", "etc/containers/policy.json", "usr/lib/pond/sshd_config", "usr/lib/systemd/system/pond-shell.service", "usr/lib/systemd/system/pond-install.service", "usr/lib/pond/install-home/.config/containers/policy.json"];
const TEXT_FOLDERS = ["etc/firewalld/zones/", "etc/sudoers.d/", "usr/lib/bootc/kargs.d/", "usr/lib/firewalld/zones/pond", "usr/lib/sysusers.d/pond"];

// A whole operating system lists more files than Node's default megabyte of output.
const LISTING_BYTES = 512 * 1024 * 1024;

const [image, base] = process.argv.slice(2);
if (image === undefined || base === undefined) throw new Error("usage: image-facts.ts <image> <base>");
const [inspected] = JSON.parse(podman("image", "inspect", image)) as { Config: object; Size: number; Os: string; Architecture: string }[];
// The base is a list of images, one for each architecture, and the image is compared with the one it was built on.
const platform = `${inspected?.Os}/${inspected?.Architecture}`;
const dir = mkdtempSync(join(tmpdir(), "pond-facts-"));
try {
  const files = listFiles(image, dir);
  process.stdout.write(JSON.stringify({ config: inspected?.Config, size: inspected?.Size, files, packages: changedPackages(image, base), capabilities: capabilities(image), text: texts(files, dir) }));
} finally {
  rmSync(dir, { recursive: true });
}

function listFiles(image: string, dir: string): FileFact[] {
  const container = podman("create", "--platform", platform, image).trim();
  try {
    podman("export", "--output", join(dir, "fs.tar"), container);
    const listing = execFileSync("tar", ["--numeric-owner", "-tvf", join(dir, "fs.tar")], { encoding: "utf8", maxBuffer: LISTING_BYTES });
    return withLinkedTypes(listing.split("\n").filter(Boolean).map(parseEntry));
  } finally {
    podman("rm", container);
  }
}

// tar lists a file's second name as a hard link, with the mode of what it names. Each gets that file's type, so a second
// name for a symlink counts as one.
function withLinkedTypes(files: readonly FileFact[]): FileFact[] {
  const types = new Map(files.filter((file) => file.type !== "hardlink").map((file) => [file.path, file.type]));
  return files.map((file) => (file.type === "hardlink" ? { ...file, type: types.get((file.target ?? "").replace(/^\.\//, "")) ?? "file" } : file));
}

// One line of `tar -tv`: "lrwxrwxrwx 0/0  0 1970-01-01 00:00 usr/bin/node -> node-24".
function parseEntry(line: string): FileFact {
  const match = /^(\S{10})\s+(\d+)\/(\d+)\s+\S+\s+\S+\s+\S+\s+(.+)$/.exec(line);
  if (match === null) throw new Error(`unexpected tar line: ${line}`);
  const [, permissions = "", uid, gid, name = ""] = match;
  const [path = "", target] = name.split(/ (?:->|link to) /);
  return { path: path.replace(/^\.\//, "").replace(/\/$/, ""), mode: modeOf(permissions), uid: Number(uid), gid: Number(gid), type: TYPES[permissions[0] ?? ""] ?? "other", ...(target === undefined ? {} : { target }) };
}

// "-rwsr-xr-t" to its numeric mode. An uppercase S or T means the special bit without execute.
function modeOf(permissions: string): number {
  const bits = [0o400, 0o200, 0o100, 0o40, 0o20, 0o10, 0o4, 0o2, 0o1];
  let mode = bits.reduce((sum, bit, i) => ("-ST".includes(permissions[i + 1] ?? "-") ? sum : sum | bit), 0);
  if ("sS".includes(permissions[3] ?? "-")) mode |= 0o4000;
  if ("sS".includes(permissions[6] ?? "-")) mode |= 0o2000;
  if ("tT".includes(permissions[9] ?? "-")) mode |= 0o1000;
  return mode;
}

/** The names of the packages the image has and its base lacks, and the other way round. */
function changedPackages(image: string, base: string): { added: string[]; removed: string[] } {
  const [ours, theirs] = [packagesOf(image), packagesOf(base)];
  return { added: [...ours].filter((name) => !theirs.has(name)).sort(), removed: [...theirs].filter((name) => !ours.has(name)).sort() };
}

function packagesOf(image: string): Set<string> {
  return new Set(podman("run", "--rm", "--platform", platform, "--network", "none", "--entrypoint", "rpm", image, "--query", "--all", "--queryformat", "%{NAME}\\n").split("\n").filter(Boolean));
}

/** Each file that holds Linux capabilities, which tar doesn't list, as `getcap` prints it: "/usr/bin/newuidmap cap_setuid=ep". */
function capabilities(image: string): string[] {
  return podman("run", "--rm", "--platform", platform, "--network", "none", "--entrypoint", "getcap", image, "-r", "/usr", "/etc", "/opt").split("\n").filter(Boolean).sort();
}

/** The text of each file the policy reads, by its path. */
function texts(files: readonly FileFact[], dir: string): Record<string, string> {
  const wanted = files.filter((file) => file.type === "file" && (TEXTS.includes(file.path) || TEXT_FOLDERS.some((folder) => file.path.startsWith(folder)))).map((file) => file.path);
  if (wanted.length > 0) execFileSync("tar", ["-xf", join(dir, "fs.tar"), "-C", dir, ...wanted]);
  return Object.fromEntries(wanted.filter((path) => existsSync(join(dir, path))).map((path) => [path, readText(join(dir, path))]));
}

// /etc/shadow comes out as it is in the image, readable by nobody.
function readText(path: string): string {
  chmodSync(path, 0o600);
  return readFileSync(path, "utf8");
}

function podman(...args: string[]): string {
  return execFileSync("podman", args, { encoding: "utf8", maxBuffer: LISTING_BYTES });
}
