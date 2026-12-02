import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseRequest, REQUEST_FILES } from "../rootfs/usr/lib/pond/control-rules.mts";

// "ssh-ed25519": the length of its name, the name, and some bytes, in base64.
const KEY = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIAcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcH me@laptop";
const ask = (file: string, body: object) => parseRequest(file, JSON.stringify(body));

describe("what the Pond's root helper takes from Mayfly", () => {
  it("turns the shell on with keys, and off, and says which request each answer is for", () => {
    assert.deepEqual(ask("shell.json", { id: "a1", action: "enable", keys: [KEY] }), { id: "a1", kind: "shell-on", keys: [KEY] });
    assert.deepEqual(ask("shell.json", { id: "a2", action: "enable", keys: KEY }), { id: "a2", kind: "shell-on", keys: [KEY] });
    assert.deepEqual(ask("shell.json", { id: "a3", action: "disable" }), { id: "a3", kind: "shell-off" });
  });

  it("refuses keys that are not keys, in a sentence for the owner, without turning anything on", () => {
    assert.deepEqual(ask("shell.json", { id: "b1", action: "enable", keys: ["command=reboot " + KEY] }), { id: "b1", problem: "That is not a public key" });
    assert.deepEqual(ask("shell.json", { id: "b2", action: "enable" }), { id: "b2", problem: "Paste a public key" });
    assert.deepEqual(ask("shell.json", { id: "b3", action: "enable", keys: [["-----BEGIN OPENSSH", "PRIVATE KEY-----"].join(" ")] }), { id: "b3", problem: "That is a private key" });
  });

  it("updates now, restarts and shuts down, each only with its own file and its own word", () => {
    assert.deepEqual(ask("update.json", { id: "c1", action: "now" }), { id: "c1", kind: "update-now" });
    assert.deepEqual(ask("power.json", { id: "c2", action: "restart" }), { id: "c2", kind: "restart" });
    assert.deepEqual(ask("power.json", { id: "c3", action: "shutdown" }), { id: "c3", kind: "shutdown" });
    assert.ok("problem" in ask("power.json", { id: "c4", action: "now" }));
    assert.ok("problem" in ask("update.json", { id: "c5", action: "restart" }));
    assert.ok("problem" in ask("shell.json", { id: "c6", action: "restart" }));
    assert.ok("problem" in ask("power.json", { id: "c7", action: "reboot; id" }));
  });

  it("takes no other file than its own, and nothing that is not a request with an id", () => {
    for (const file of ["../shell.json", "shell.json.part", "root.json", ""]) assert.ok("problem" in ask(file, { id: "d1", action: "enable", keys: [KEY] }), file);
    assert.deepEqual(parseRequest("power.json", "not json"), { problem: "That is not a request" });
    assert.deepEqual(parseRequest("power.json", "[]"), { problem: "That is not a request" });
    assert.deepEqual(parseRequest("power.json", "null"), { problem: "That is not a request" });
    assert.deepEqual(ask("power.json", { action: "restart" }), { problem: "A request has an id" });
    for (const id of ["", "a b", "a/b", "x".repeat(65), 7, "../x"]) assert.deepEqual(ask("power.json", { id, action: "restart" }), { problem: "A request has an id" }, JSON.stringify(id));
  });

  it("is the three files and no more", () => {
    assert.deepEqual([...REQUEST_FILES], ["shell.json", "update.json", "power.json"]);
  });
});
