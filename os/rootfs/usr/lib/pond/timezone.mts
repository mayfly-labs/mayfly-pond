// Sets the Pond's time zone from the one its owner's phone gave at setup, so the night's update switches at their night, not at
// 03:00 UTC. Root runs it, when the setup page writes the zone (pond-timezone.path), and at every boot, since a rollback puts /etc
// back and the zone is kept in /var. The file the setup page writes is the sandbox's, which only a zone passes: see timezone-rules.mts.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { validZone } from "./timezone-rules.mts";

const FROM_SETUP = "/run/pond-setup/timezone";
const FOLDER = "/var/lib/pond";
const KEPT = `${FOLDER}/timezone`;
const ZONES = "/usr/share/zoneinfo";

// A file no bigger than a name, and only a name from the database: nothing else is read, said or run.
function zoneIn(path: string): string | undefined {
  try {
    if (!existsSync(path) || statSync(path).size > 100) return undefined;
    const zone = validZone(readFileSync(path, "utf8"));
    return zone !== undefined && existsSync(`${ZONES}/${zone}`) && statSync(`${ZONES}/${zone}`).isFile() ? zone : undefined;
  } catch {
    return undefined;
  }
}

try {
  const given = zoneIn(FROM_SETUP);
  const zone = given ?? zoneIn(KEPT);
  if (zone === undefined) {
    console.log(given === undefined && existsSync(FROM_SETUP) ? "The zone the setup page gave isn't one: no change" : "No time zone chosen: the Pond keeps its own");
  } else {
    if (given !== undefined) {
      mkdirSync(FOLDER, { recursive: true });
      writeFileSync(KEPT, `${zone}\n`, { mode: 0o644 });
    }
    const now = execFileSync("timedatectl", ["show", "--property=Timezone", "--value"], { encoding: "utf8", timeout: 30_000 }).trim();
    if (now !== zone) execFileSync("timedatectl", ["set-timezone", zone], { timeout: 30_000 });
    console.log(`The time zone is ${zone}`);
  }
} catch (error) {
  console.error(`timezone: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
