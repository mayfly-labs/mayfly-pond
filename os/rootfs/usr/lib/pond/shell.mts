// The owner's shell, around sshd: pond-shell.service runs these. `prepare` makes the host key and says where sshd may listen, `open`
// lets the tailnet through the firewall to it and lets mayfly sign in beside root, and `close` takes both away. sshd itself is started
// by systemd, in its own SELinux domain, with the options `prepare` leaves in /run/pond/shell.env. control.mts puts the keys in place.
//
// POND_SHELL_LISTEN and POND_SHELL_SOURCES, comma-separated, stand in for the tailnet's addresses and ranges. A VM that has no
// tailnet sets them, to look at the shell from the home network it has; a Pond has no use for them, and only root can set them.
import { execFile } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { promisify } from "node:util";
import { firewallRules, listenOptions, TAILNET_SOURCES } from "./shell-rules.mts";

const run = promisify(execFile);

const SHELL = "/var/lib/pond/shell";
const HOST_KEY = `${SHELL}/ssh_host_ed25519_key`;
const ENVIRONMENT = "/run/pond/shell.env";
const ZONE = "pond";

const list = (text: string | undefined): string[] | undefined => text?.split(",").map((part) => part.trim()).filter((part) => part !== "");

/** The addresses the box has on its tailnet, which Tailscale says, none until it has joined. */
async function tailnetAddresses(): Promise<string[]> {
  const asked = async (family: "-4" | "-6"): Promise<string[]> => (await run("tailscale", ["ip", family]).catch(() => ({ stdout: "" }))).stdout.split("\n").map((line) => line.trim()).filter((line) => line !== "");
  return [...(await asked("-4")), ...(await asked("-6"))];
}

const sources = list(process.env.POND_SHELL_SOURCES) ?? [...TAILNET_SOURCES];

// Opening that fails fails the shell, which says why: a shell that runs and can't be reached is worse than one that says so.
// Closing is for when it stops, and a rule that is already gone is no trouble.
async function firewall(change: "--add-rich-rule" | "--remove-rich-rule"): Promise<void> {
  for (const rule of firewallRules(sources)) {
    const done = run("firewall-cmd", [`--zone=${ZONE}`, `${change}=${rule}`]);
    if (change === "--add-rich-rule") await done;
    else await done.catch(() => undefined);
  }
}

// mayfly, which runs the apps, can sign in while the shell is on, to look after them without being root, and at no other time. Set
// here rather than in the image: sysusers leaves an account that exists as it is, so a Pond set up before would keep its nologin.
async function mayflyShell(shell: "/bin/bash" | "/usr/sbin/nologin"): Promise<void> {
  await run("usermod", ["--shell", shell, "mayfly"]);
}

async function open(): Promise<void> {
  await firewall("--add-rich-rule");
  await mayflyShell("/bin/bash");
}

// Both, whatever happens to either.
async function close(): Promise<void> {
  await Promise.all([firewall("--remove-rich-rule"), mayflyShell("/usr/sbin/nologin")]);
}

async function prepare(): Promise<void> {
  mkdirSync(SHELL, { recursive: true, mode: 0o755 });
  // Here and not in /etc, which a rollback puts back: the Pond's fingerprint stays the same for its owner.
  if (!existsSync(HOST_KEY)) await run("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-C", "pond", "-f", HOST_KEY]);
  chmodSync(HOST_KEY, 0o600);
  await run("chcon", ["--type=sshd_key_t", HOST_KEY, `${HOST_KEY}.pub`]);
  const options = listenOptions(list(process.env.POND_SHELL_LISTEN) ?? (await tailnetAddresses()));
  // Without an address on the tailnet, sshd would listen nowhere it should not, and it isn't started: systemd tries again.
  if (options === undefined) throw new Error("The box has no address on a tailnet yet");
  mkdirSync("/run/pond", { recursive: true, mode: 0o755 });
  writeFileSync(ENVIRONMENT, `SSHD_OPTS=${options}\n`, { mode: 0o644 });
}

try {
  const [command] = process.argv.slice(2);
  if (command === "prepare") await prepare();
  else if (command === "open") await open();
  else if (command === "close") await close();
  else throw new Error("usage: shell.mts prepare|open|close");
} catch (error) {
  console.error(`shell: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
