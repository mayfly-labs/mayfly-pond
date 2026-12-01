// Makes the setup code at first boot, unless the Pond has one, and says where to set the Pond up on the console, which the
// journal keeps too. The screen, a VM's or a Pi's with one, shows it with a QR code: screen.mts draws that. Root runs it, and the
// code stays in a file only root can read: systemd hands it to the setup page.
import { randomInt } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

const PATH = "/var/lib/pond/setup-code";
// Crockford's letters and digits: no I, L, O or U, so it can't be misread from a screen. 80 bits, and the page stops
// listening for a minute after five wrong tries.
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

const kept = await readFile(PATH, "utf8").then((text) => text.trim(), () => undefined);
const code = kept ?? Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("")).join("-");
if (kept === undefined) await writeFile(PATH, `${code}\n`, { mode: 0o600, flag: "wx" });
console.log(`Set up this Pond from a phone on the same network at http://pond.local/#${code}`);
