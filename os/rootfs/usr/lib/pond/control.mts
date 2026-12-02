// The Pond's root helper: does what Mayfly asks that only root can, and nothing else. Mayfly runs as an ordinary user, and leaves a
// file for each kind of request in a folder only it can write; pond-control.path starts this when one appears. Each file is read
// without following a link, checked by control-rules.mts, answered in /run/pond/results for Mayfly to read, and removed. What Mayfly
// can ask is in control-rules.mts, and is short on purpose: Mayfly runs the owner's apps, so an app that escaped its pod would be
// the one asking.
import { execFile } from "node:child_process";
import { closeSync, constants, fstatSync, mkdirSync, openSync, readSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { promisify } from "node:util";
import { MAX_REQUEST_BYTES, REQUEST_FILES, parseRequest, type Answer, type Request } from "./control-rules.mts";

const run = promisify(execFile);

const REQUESTS = "/var/lib/pond/ask/requests";
const SHELL = "/var/lib/pond/shell";
const KEYS = `${SHELL}/authorized_keys`;
const RESULTS = "/run/pond/results";

/** The text of a request Mayfly left, if it is a plain file of Mayfly's and small: not a link to something else, or a pipe. */
function read(path: string, owner: number): string | undefined {
  let fd: number;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch {
    return undefined;
  }
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.uid !== owner || stat.size > MAX_REQUEST_BYTES) return undefined;
    const buffer = Buffer.alloc(stat.size);
    return readSync(fd, buffer, 0, stat.size, 0) === stat.size ? buffer.toString("utf8") : undefined;
  } finally {
    closeSync(fd);
  }
}

function answer(file: string, given: Answer): void {
  mkdirSync(RESULTS, { recursive: true, mode: 0o755 });
  writeFileSync(`${RESULTS}/${file}.part`, JSON.stringify(given), { mode: 0o644 });
  renameSync(`${RESULTS}/${file}.part`, `${RESULTS}/${file}`);
}

/** Puts the owner's keys where the shell's sshd reads them, labelled as SELinux lets sshd read them, and starts the shell again. */
async function shellOn(keys: readonly string[]): Promise<void> {
  mkdirSync(SHELL, { recursive: true, mode: 0o755 });
  writeFileSync(`${KEYS}.part`, `${keys.join("\n")}\n`, { mode: 0o644 });
  await run("chcon", ["--type=sshd_key_t", `${KEYS}.part`]);
  renameSync(`${KEYS}.part`, KEYS);
  await run("systemctl", ["restart", "--no-block", "pond-shell.service"]);
}

async function shellOff(): Promise<void> {
  rmSync(KEYS, { force: true });
  await run("systemctl", ["stop", "pond-shell.service"]);
}

/** What a request asks of the box, once it passed. Power comes after its answer is written, since the box goes away. */
async function carryOut(request: Request): Promise<void> {
  switch (request.kind) {
    case "shell-on":
      return shellOn(request.keys);
    case "shell-off":
      return shellOff();
    case "update-now":
      return void (await run("systemctl", ["start", "--no-block", "pond-update-now.service"]));
    case "restart":
      return void (await run("systemctl", ["--no-block", "reboot"]));
    case "shutdown":
      return void (await run("systemctl", ["--no-block", "poweroff"]));
  }
}

const owner = Number((await run("id", ["--user", "mayfly"])).stdout.trim());

for (const file of REQUEST_FILES) {
  const path = `${REQUESTS}/${file}`;
  const text = read(path, owner);
  // Always removed, however it came out, or the folder would keep this unit running.
  rmSync(path, { force: true });
  if (text === undefined) continue;
  const request = parseRequest(file, text);
  if ("problem" in request) {
    if (request.id !== undefined) answer(file, { id: request.id, ok: false, problem: request.problem, at: Date.now() });
    console.log(`${file}: ${request.problem}`);
    continue;
  }
  try {
    if (request.kind === "restart" || request.kind === "shutdown") answer(file, { id: request.id, ok: true, at: Date.now() });
    await carryOut(request);
    if (request.kind !== "restart" && request.kind !== "shutdown") answer(file, { id: request.id, ok: true, at: Date.now() });
    console.log(`${file}: ${request.kind}`);
  } catch (error) {
    answer(file, { id: request.id, ok: false, problem: "The Pond could not do that", at: Date.now() });
    console.error(`${file}: ${request.kind} failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}
