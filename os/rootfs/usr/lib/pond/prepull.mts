// Pulls the images the next Mayfly pins before the Pond switches to it, so its apps still run if the internet goes after the update.
// The update units run this as root after they download an image: it reads images.json from the staged image, which bootc keeps in its
// repository until the reboot, and pulls each image the box lacks as mayfly, whose Podman runs the apps. A failure never holds an
// update back: an image missed here is pulled when Mayfly needs it, as it always has.
//
// POND_PREPULL_LIST names a file to read the list from in place of the staged image. A VM sets it, to try the pulling without an
// update to stage; only root can.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { imagesIn } from "./prepull-rules.mts";

const run = (command: string, args: readonly string[]): string => execFileSync(command, [...args], { encoding: "utf8", timeout: 600_000, stdio: ["ignore", "pipe", "pipe"] });

function listText(): string | undefined {
  if (process.env.POND_PREPULL_LIST !== undefined) return readFileSync(process.env.POND_PREPULL_LIST, "utf8");
  const bootc = JSON.parse(run("bootc", ["status", "--format=json"])) as { status?: { staged?: { ostree?: { checksum?: string } } | null } };
  const staged = bootc.status?.staged?.ostree?.checksum;
  if (typeof staged !== "string" || !/^[0-9a-f]{64}$/.test(staged)) return undefined;
  try {
    return run("ostree", ["--repo=/sysroot/ostree/repo", "cat", staged, "/usr/lib/mayfly/images.json"]);
  } catch {
    // An image of a Mayfly that doesn't list its images yet.
    return undefined;
  }
}

const text = listText();
if (text === undefined) {
  console.log("No images listed for the next image: nothing to pull");
} else {
  const listed = imagesIn(text);
  if ("problem" in listed) {
    console.error(`prepull: ${listed.problem}`);
  } else {
    const uid = run("id", ["--user", "mayfly"]).trim();
    const asMayfly = (...args: string[]): string => run("runuser", ["--user", "mayfly", "--", "env", "--ignore-environment", "PATH=/usr/bin", "HOME=/var/home/mayfly", `XDG_RUNTIME_DIR=/run/user/${uid}`, "podman", ...args]);
    for (const image of listed.images) {
      try {
        asMayfly("image", "exists", image);
        console.log(`Already here: ${image}`);
      } catch {
        try {
          asMayfly("pull", "--quiet", image);
          console.log(`Pulled ${image}`);
        } catch (error) {
          console.error(`prepull: could not pull ${image}: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
        }
      }
    }
  }
}
