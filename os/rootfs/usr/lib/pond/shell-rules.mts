// The owner's shell, as rules: which public keys a Pond takes, where its SSH server may listen, and who the firewall lets reach it.
// The unprivileged side of the box, Mayfly, asks for the shell with keys it was given in a page, so everything here is checked as
// if a stranger wrote it: control.mts and shell.mts, which run as root, take nothing that has not passed.

/** The kinds of key sshd takes that a Pond accepts: no DSA, and no certificates. */
const KEY_TYPES = [
  "ssh-ed25519",
  "sk-ssh-ed25519@openssh.com",
  "ecdsa-sha2-nistp256",
  "ecdsa-sha2-nistp384",
  "ecdsa-sha2-nistp521",
  "sk-ecdsa-sha2-nistp256@openssh.com",
  "ssh-rsa",
];

/** Keys an owner may give: one for each of their computers, and then some. */
export const MAX_KEYS = 8;
/** A 4096-bit RSA key is about 730 characters of base64. */
const MAX_KEY_CHARACTERS = 1500;

// A type, the key as base64, and a comment of printable characters. No options come first, so a line can't carry a `command=` or a
// `from=` of its own.
const KEY = new RegExp(`^(${KEY_TYPES.map((type) => type.replaceAll(/[.+]/g, "\\$&")).join("|")}) ([A-Za-z0-9+/]+={0,3})(?: ([\\x20-\\x7e]{0,100}))?$`);

/** Whether a key's own bytes name the type its line says, as every key sshd writes does: a length, then the type. */
function namesItsType(type: string, body: string): boolean {
  const bytes = Buffer.from(body, "base64");
  return bytes.length > 4 + type.length && bytes.readUInt32BE(0) === type.length && bytes.subarray(4, 4 + type.length).toString("latin1") === type;
}

/** The keys in some text, one a line, as lines sshd reads, or what is wrong, in a sentence for the owner. */
export function parseKeys(input: unknown): { readonly keys: readonly string[] } | { readonly problem: string } {
  const given = Array.isArray(input) ? input : typeof input === "string" ? input.split("\n") : [];
  if (given.some((line) => typeof line !== "string")) return { problem: "That is not a public key" };
  const lines = (given as string[]).map((line) => line.trim()).filter((line) => line !== "");
  if (lines.length === 0) return { problem: "Paste a public key" };
  if (lines.some((line) => line.includes("PRIVATE KEY"))) return { problem: "That is a private key" };
  if (lines.length > MAX_KEYS) return { problem: `Give at most ${MAX_KEYS} keys` };
  const keys: string[] = [];
  for (const line of lines) {
    const [, type, body, comment] = KEY.exec(line) ?? [];
    if (type === undefined || body === undefined || line.length > MAX_KEY_CHARACTERS || !namesItsType(type, body)) return { problem: "That is not a public key" };
    keys.push(comment === undefined ? `${type} ${body}` : `${type} ${body} ${comment}`);
  }
  return { keys: [...new Set(keys)] };
}

/** What `ssh-keygen -l` says of a file of keys, as the fingerprints, and the comment each key came with. */
export function fingerprintsOf(listing: string): string[] {
  return listing.split("\n").flatMap((line) => {
    const [, print, comment] = /^\d+ (SHA256:[A-Za-z0-9+/]+) ?(.*) \([A-Z0-9-]+\)$/.exec(line.trim()) ?? [];
    return print === undefined ? [] : [comment === undefined || comment === "" ? print : `${print} ${comment}`];
  });
}

/** Tailscale's addresses: 100.64.0.0/10 for IPv4, and a /48 of unique local addresses for IPv6. */
export const TAILNET_SOURCES = ["100.64.0.0/10", "fd7a:115c:a1e0::/48"] as const;

const ADDRESS = /^(?:\d{1,3}(?:\.\d{1,3}){3}|[0-9a-f:]+)$/i;
const CIDR = /^(?:\d{1,3}(?:\.\d{1,3}){3}\/\d{1,2}|[0-9a-f:]+\/\d{1,3})$/i;

/** Where sshd listens, as the options its command line takes: only the addresses given, which are the box's on its tailnet. */
export function listenOptions(addresses: readonly string[]): string | undefined {
  const valid = addresses.filter((address) => ADDRESS.test(address));
  return valid.length === 0 || valid.length !== addresses.length ? undefined : valid.map((address) => `-o ListenAddress=${address}`).join(" ");
}

/** The firewall's rich rules that let SSH in from these networks and no others. */
export function firewallRules(sources: readonly string[]): string[] {
  return sources.filter((source) => CIDR.test(source)).map((source) => `rule family="${source.includes(":") ? "ipv6" : "ipv4"}" source address="${source}" service name="ssh" accept`);
}

/** What the owner is shown of the shell: whether sshd runs, with which keys, and the command that reaches it. */
export interface ShellStatus {
  readonly keys: readonly string[];
  readonly running: boolean;
  /** `ssh root@pond.tail1a2b.ts.net`, once the box is on a tailnet and a key is in. */
  readonly command: string | null;
}

export function shellStatus(fingerprints: readonly string[], running: boolean, host: string | null): ShellStatus {
  return { keys: fingerprints, running, command: fingerprints.length > 0 && host !== null ? `ssh root@${host}` : null };
}
