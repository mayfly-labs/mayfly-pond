// A Pond remembers an image that failed its health check, and doesn't switch to it again. Root runs it, two ways:
//   record  greenboot's red.d runs this when a boot fails: it writes down the image that is booted.
//   allow   pond-update-apply.service runs this first: it exits 3, which systemd takes as "skip this", when the image staged
//           for the night is one that failed here before. When it can't tell, it says nothing and lets the update go on.
// Without it, a release that fails its check is downloaded, switched to, failed and rolled back each night until the next one.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { digestOf, parseFailed, remember, stagedHasFailed, type BootcDeployments } from "./update-guard.mts";

const FOLDER = "/var/lib/pond";
const FAILED = `${FOLDER}/failed-images`;
const SKIP = 3;

const failed = (): string[] => {
  try {
    return parseFailed(readFileSync(FAILED, "utf8"));
  } catch {
    return [];
  }
};
const bootc = (): BootcDeployments => JSON.parse(execFileSync("bootc", ["status", "--format=json"], { encoding: "utf8", timeout: 60_000 })) as BootcDeployments;

try {
  const [command] = process.argv.slice(2);
  if (command === "record") {
    const digest = digestOf(bootc(), "booted");
    if (digest === undefined) throw new Error("bootc doesn't say which image is booted");
    mkdirSync(FOLDER, { recursive: true });
    writeFileSync(FAILED, `${remember(failed(), digest).join("\n")}\n`, { mode: 0o644 });
    console.log(`Remembering that ${digest} failed its health check`);
  } else if (command === "allow") {
    if (stagedHasFailed(bootc(), failed())) {
      console.log("The image staged for tonight failed its health check on this Pond before, so it is skipped");
      process.exit(SKIP);
    }
  } else {
    throw new Error("usage: failed-image.mts record|allow");
  }
} catch (error) {
  // A fault here must not keep a Pond from updating, or from failing a boot as it should: say so, and go on.
  console.error(`failed-image: ${error instanceof Error ? error.message : String(error)}`);
}
