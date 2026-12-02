import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { fingerprintsOf, firewallRules, listenOptions, MAX_KEYS, parseKeys, shellStatus, TAILNET_SOURCES } from "../rootfs/usr/lib/pond/shell-rules.mts";

/** A key's bytes as ssh-keygen writes them to start: the length of the type's name, the name, then whatever the key is. */
const blob = (type: string, filler = 32): string => {
  const name = Buffer.from(type, "latin1");
  const length = Buffer.alloc(4);
  length.writeUInt32BE(name.length);
  return Buffer.concat([length, name, Buffer.alloc(filler, 7)]).toString("base64");
};
const key = (type: string, filler?: number): string => `${type} ${blob(type, filler)}`;
const ED25519 = key("ssh-ed25519");
const RSA = key("ssh-rsa", 520);

describe("which public keys a Pond takes for its owner's shell", () => {
  it("takes the kinds of key a person has, with or without a comment, one a line or as a list", () => {
    assert.deepEqual(parseKeys(ED25519), { keys: [ED25519] });
    assert.deepEqual(parseKeys(`${ED25519} me@laptop\n\n  ${RSA}  \n`), { keys: [`${ED25519} me@laptop`, RSA] });
    const others = [key("sk-ssh-ed25519@openssh.com"), key("ecdsa-sha2-nistp256"), key("ecdsa-sha2-nistp384"), key("ecdsa-sha2-nistp521"), key("sk-ecdsa-sha2-nistp256@openssh.com")];
    assert.deepEqual(parseKeys([ED25519, ...others]), { keys: [ED25519, ...others] });
  });

  it("takes each key once", () => {
    assert.deepEqual(parseKeys(`${ED25519}\n${ED25519}`), { keys: [ED25519] });
  });

  it("takes nothing that carries options of its own, or more than a key, or a line that is not one", () => {
    for (const bad of [
      `command="/bin/sh -c reboot" ${ED25519}`,
      `from="*" ${ED25519}`,
      `no-pty,${ED25519}`,
      key("ssh-dss"),
      key("ssh-ed25519-cert-v01@openssh.com"),
      "ssh-ed25519",
      "ssh-ed25519 not base64!",
      // Base64 that is not a key: its own bytes don't name the type the line does.
      `ssh-ed25519 ${blob("ssh-rsa")}`,
      "ssh-ed25519 AAAA",
      `ssh-rsa ${"A".repeat(720)}==`,
      `${ED25519}\u0000`,
      `${ED25519} comment\twith a tab`,
      `${ED25519} ${"x".repeat(101)}`,
      `${ED25519}; reboot`,
      `${ED25519} a\rb`,
      "ssh-rsa " + "A".repeat(1600),
      "hello",
      "https://github.com/me.keys",
    ]) {
      assert.deepEqual(parseKeys(bad), { problem: "That is not a public key" }, JSON.stringify(bad.slice(0, 40)));
    }
  });

  it("says when what was pasted is a private key, and when nothing was", () => {
    assert.deepEqual(parseKeys(["-----BEGIN OPENSSH", "PRIVATE KEY-----"].join(" ") + "\nb3BlbnNzaC1rZXktdjEAAAAA"), { problem: "That is a private key" });
    for (const empty of ["", "  \n \n", [], [""], null, undefined, 7, {}]) assert.deepEqual(parseKeys(empty), { problem: "Paste a public key" });
    assert.deepEqual(parseKeys([ED25519, 7]), { problem: "That is not a public key" });
  });

  it("takes only so many", () => {
    const keys = (count: number) => Array.from({ length: count }, (_, n) => key("ssh-ed25519", 32 + n));
    assert.equal("keys" in parseKeys(keys(MAX_KEYS)), true);
    assert.deepEqual(parseKeys(keys(MAX_KEYS + 1)), { problem: `Give at most ${MAX_KEYS} keys` });
  });
});

describe("where the owner's shell listens and who may reach it", () => {
  it("listens on the addresses it is given and no others, and not at all without one", () => {
    assert.equal(listenOptions(["100.101.102.103", "fd7a:115c:a1e0::1"]), "-o ListenAddress=100.101.102.103 -o ListenAddress=fd7a:115c:a1e0::1");
    assert.equal(listenOptions([]), undefined);
    for (const bad of [["0.0.0.0; reboot"], ["100.1.1.1", "$(reboot)"], ["100.1.1.1 -o PermitRootLogin=yes"], ["host.name"], [""]]) assert.equal(listenOptions(bad), undefined, JSON.stringify(bad));
  });

  it("lets only the tailnet's addresses reach it, as one rule for each family", () => {
    assert.deepEqual(firewallRules(TAILNET_SOURCES), [
      'rule family="ipv4" source address="100.64.0.0/10" service name="ssh" accept',
      'rule family="ipv6" source address="fd7a:115c:a1e0::/48" service name="ssh" accept',
    ]);
    assert.deepEqual(firewallRules(["not a network", "0.0.0.0/0 reject", '1.2.3.4/32" accept'.slice(0, 0)]), []);
  });

  it("says what the owner needs of the shell: its keys, whether it runs, and the command that reaches it", () => {
    const prints = fingerprintsOf("256 SHA256:abc+/123 me@laptop (ED25519)\n3072 SHA256:def456  (RSA)\nnot a listing\n");

    assert.deepEqual(prints, ["SHA256:abc+/123 me@laptop", "SHA256:def456"]);
    assert.deepEqual(shellStatus(prints, true, "pond.tail1a2b.ts.net"), { keys: prints, running: true, command: "ssh root@pond.tail1a2b.ts.net" });
    assert.deepEqual(shellStatus([], false, "pond.tail1a2b.ts.net"), { keys: [], running: false, command: null });
    assert.equal(shellStatus(prints, false, null).command, null);
  });
});
