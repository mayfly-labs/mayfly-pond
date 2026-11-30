// Makes the setup code at first boot, unless the Pond has one, and says on its screen where to set the Pond up: the screen of
// a VM, or a Pi with one, shows /etc/issue.d above its login prompt. Root runs it, and the code stays in a file only root can
// read: systemd hands it to the setup page. Setup removes what the screen shows once it's done.
import { randomInt } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";

const PATH = "/var/lib/pond/setup-code";
const SCREEN = "/etc/issue.d/pond.issue";
// Crockford's letters and digits: no I, L, O or U, so it can't be misread from a screen. 80 bits, and the page stops
// listening for a minute after five wrong tries.
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

const kept = await readFile(PATH, "utf8").then((text) => text.trim(), () => undefined);
const code = kept ?? Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("")).join("-");
if (kept === undefined) await writeFile(PATH, `${code}\n`, { mode: 0o600, flag: "wx" });
const where = `http://pond.local/#${code}`;
console.log(`Set up this Pond from a phone on the same network at ${where}`);
await mkdir("/etc/issue.d", { recursive: true });
await writeFile(SCREEN, `\nSet up this Pond from a phone on the same network:\n\n    ${where}\n\n`, { mode: 0o644 });
