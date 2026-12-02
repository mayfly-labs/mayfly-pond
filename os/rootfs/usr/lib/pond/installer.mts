// The installer of the Pond's USB stick, on the screen and keyboard of the computer it started: it lists the disks inside,
// and installs the Pond onto the one chosen once its erasing is confirmed. Root runs it, from pond-install.service, which only
// the stick's boot starts. What it does it also says to the journal and the first serial port, where a computer without a
// screen, or CI, can follow.
import { execFile, spawn } from "node:child_process";
import { constants, existsSync } from "node:fs";
import { open } from "node:fs/promises";
import { createInterface } from "node:readline/promises";
import { promisify } from "node:util";
import { chosen, confirmed, LSBLK, offered, sameDisk, screens, steps, type Disk, type Step } from "./installer-rules.mts";

const run = promisify(execFile);
const keyboard = createInterface({ input: process.stdin, output: process.stdout });

async function log(words: string): Promise<void> {
  console.error(`POND-INSTALLER ${words}`);
  try {
    // Without waiting on the line, which may lead nowhere.
    const serial = await open("/dev/ttyS0", constants.O_WRONLY | constants.O_NOCTTY | constants.O_NONBLOCK);
    try {
      await serial.write(`POND-INSTALLER ${words}\r\n`);
    } finally {
      await serial.close();
    }
  } catch {
    // Most computers have no serial port.
  }
}

const ask = (screen: string): Promise<string> => keyboard.question(`${screen}  > `);

const disks = async (): Promise<Disk[]> => offered((await run("lsblk", [...LSBLK])).stdout);

/** Runs a step, showing what it says as it says it, and gives its last lines if it fails. */
function runStep({ says, command, args, env, mayFail }: Step): Promise<readonly string[] | null> {
  process.stdout.write(`\n  ${says}…\n`);
  return new Promise((resolve) => {
    const last: string[] = [];
    const child = spawn(command, [...args], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, ...env } });
    const heard = (data: Buffer): void => {
      process.stdout.write(data);
      process.stderr.write(data);
      last.push(...data.toString().split("\n").filter((line) => line.trim() !== ""));
      last.splice(0, Math.max(0, last.length - 8));
    };
    child.stdout.on("data", heard);
    child.stderr.on("data", heard);
    child.on("error", (error) => resolve(mayFail ? null : [error.message]));
    child.on("close", (code) => resolve(code === 0 || mayFail ? null : last));
  });
}

async function install(disk: Disk): Promise<readonly string[] | null> {
  process.stdout.write(screens.working(disk));
  for (const step of steps(disk.path)) {
    await log(step.says);
    const failed = await runStep(step);
    if (failed !== null) return failed;
  }
  return null;
}

async function main(): Promise<void> {
  if (!existsSync("/sys/firmware/efi")) {
    await log("started without UEFI");
    await ask(screens.notUefi());
    await run("systemctl", ["poweroff"]);
    return;
  }
  for (;;) {
    const found = await disks();
    await log(`offers ${found.map((disk) => disk.path).join(" ") || "no disk"}`);
    const answer = await ask(screens.disks(found));
    if (answer.trim().toLowerCase() === "p") {
      await run("systemctl", ["poweroff"]);
      return;
    }
    const disk = chosen(answer, found);
    if (disk === undefined) continue;
    await log(`asks to confirm ${disk.path}`);
    if (!confirmed(await ask(screens.confirm(disk)))) {
      await log("not confirmed");
      continue;
    }
    if (!(await disks()).some((now) => sameDisk(now, disk))) continue;
    await log(`installing onto ${disk.path}`);
    const failed = await install(disk);
    if (failed !== null) {
      for (const line of failed) await log(`said ${line}`);
      await log("failed");
      await ask(screens.failed(failed));
      continue;
    }
    await log("installed");
    await ask(screens.done());
    await run("systemctl", ["reboot"]);
    return;
  }
}

await main();
keyboard.close();
