import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { backupCheck, diskCheck, healthCheck, homeAddress, logoOf, screen, tailscaleCheck, timeOfDay, updatesCheck, type View } from "../rootfs/usr/lib/pond/screen-view.mts";

const welcome = readFileSync(new URL("../rootfs/usr/lib/pond/welcome.ans", import.meta.url), "utf8");
const logo = logoOf(welcome);
const QR = Array.from({ length: 17 }, () => "█".repeat(33)).join("\n");
const CODE = "K7QM-2XRV-9PDW-T4HB";

/** What a line shows, without its colours. */
const shown = (text: string) => text.replaceAll(/\x1b\[[0-9;]*[A-Za-z]/g, "");

const setup: View = { setup: true, waiting: false, url: `http://pond.local/#${CODE}`, lanUrl: `http://192.168.1.23/#${CODE}`, qr: QR };
const noNetwork: View = { setup: true, waiting: "network" };
const starting: View = { setup: true, waiting: "page" };
const status: View = {
  setup: false,
  page: "https://pond.tail1a2b.ts.net:38099/",
  qr: QR,
  checks: [
    { name: "Tailscale", light: "ok", text: "on your tailnet as pond.tail1a2b.ts.net" },
    { name: "Mayfly", light: "bad", text: "not answering yet" },
  ],
  lan: "192.168.1.23",
};

const signedOut: View = {
  setup: false,
  page: null,
  qr: QR,
  checks: [{ name: "Tailscale", light: "bad", text: "signed out, so no one reaches Mayfly" }],
  lan: "192.168.1.23",
  recovery: { url: "http://pond.local/", lanUrl: "http://192.168.1.23/" },
};

describe("the Pond's screen", () => {
  it("keeps the logo alone from the welcome's art, its colours kept, and every row as wide", () => {
    assert.ok(logo.length >= 20);
    for (const row of logo) assert.equal([...shown(row)].length, 40);
    assert.match(logo[5] ?? "", /\x1b\[38;2;/);
    assert.doesNotMatch(shown(logo.join("\n")), /Because every little app/);
  });

  it("before setup, shows where to set the Pond up, with the code, on pond.local and at its address on the home network", () => {
    const text = shown(screen(setup, logo));

    assert.ok(text.includes(`http://pond.local/#${CODE}`));
    assert.ok(text.includes(`http://192.168.1.23/#${CODE}`));
    assert.match(text, /Scan with a phone on this network/);
  });

  it("before setup, shows no code and no QR code until a phone on the home network could open the page, and says what it waits on", () => {
    for (const view of [noNetwork, starting]) {
      const text = shown(screen(view, logo));
      assert.doesNotMatch(text, /Scan with|pond\.local\/#|[0-9A-Z]{4}-[0-9A-Z]{4}/);
      for (const row of text.split("\n").slice(0, logo.length)) assert.ok([...row].length <= 40, `the logo alone, nothing beside it: ${row}`);
    }
    assert.match(shown(screen(noNetwork, logo)), /Waiting for the home network[^]*Bridged/);
    assert.match(shown(screen(starting, logo)), /Starting the setup page…/);
  });

  it("after setup, shows where Mayfly is and how each part is doing, with a mark for each, and never a setup code", () => {
    const text = screen(status, logo);

    assert.ok(shown(text).includes("Mayfly is at https://pond.tail1a2b.ts.net:38099/"));
    assert.match(shown(text), /✓ Tailscale {2}on your tailnet/);
    assert.match(text, /\x1b\[38;2;248;113;113m✗\x1b\[0m Mayfly/);
    assert.doesNotMatch(text, /#[0-9A-Z]{4}-/);
  });

  it("signed out of Tailscale, says where to bring the Pond back from a phone on the home network, with no code in the address", () => {
    const text = shown(screen(signedOut, logo));

    assert.ok(text.includes("http://pond.local/"));
    assert.ok(text.includes("http://192.168.1.23/"));
    assert.match(text, /Scan with a phone on this network/);
    assert.match(text, /recovery code/);
    assert.doesNotMatch(text, /#[0-9A-Z]{4}-|Nothing answers there/);
    assert.match(shown(screen(status, logo)), /Scan with a phone on your tailnet/);
  });

  it("starts with a clean screen, so the system's own greeting goes, and fits 80 columns", () => {
    for (const view of [noNetwork, starting, setup, status, signedOut]) {
      const text = screen(view, logo);
      assert.ok(text.startsWith("\x1b[2J\x1b[H"));
      for (const line of shown(text).split("\n")) assert.ok([...line].length <= 80, line);
    }
  });

  it("holds no backslash, which the console's agetty would read as one of its own escapes", () => {
    assert.doesNotMatch([noNetwork, starting, setup, status, signedOut].map((view) => screen(view, logo)).join(""), /\\/);
  });
});

describe("how each part of the Pond is doing", () => {
  it("says Tailscale is on, signed out or starting, and never names the owner's account", () => {
    const running = { BackendState: "Running", Self: { DNSName: "pond.tail1a2b.ts.net.", UserID: 1 }, User: { "1": { LoginName: "you@example.com" } }, CertDomains: ["pond.tail1a2b.ts.net"] };

    assert.deepEqual(tailscaleCheck(running), { name: "Tailscale", light: "ok", text: "Connected as pond.tail1a2b.ts.net." });
    assert.equal(tailscaleCheck({ BackendState: "NeedsLogin" }).light, "bad");
    assert.equal(tailscaleCheck({ BackendState: "Starting" }).light, "wait");
  });

  it("warns of a key that expires, and louder when it soon will", () => {
    const now = Date.parse("2026-12-02T12:00:00Z");
    const expiring = (KeyExpiry: string) => tailscaleCheck({ BackendState: "Running", Self: { DNSName: "pond.tail1a2b.ts.net.", KeyExpiry }, CertDomains: ["pond.tail1a2b.ts.net"] }, now);

    assert.deepEqual(expiring("2027-05-31T12:00:00Z"), { name: "Tailscale", light: "wait", text: "Key expires in 180 days. Turn expiry off in Machines." });
    assert.equal(expiring("2026-12-16T12:00:00Z").light, "bad");
    assert.match(expiring("2026-12-02T13:00:00Z").text, /in 1 day\./);
    // Go's zero time is no expiry.
    assert.equal(expiring("0001-01-01T00:00:00Z").light, "ok");
  });

  it("says how the last backup went, by its time and whether it went wrong, and nothing else Mayfly wrote", () => {
    const now = Date.parse("2026-12-02T12:00:00Z");
    const ended = (at: string, problem: string | null) => JSON.stringify({ at: Date.parse(at), problem }, null, 2);

    assert.deepEqual(backupCheck(null, "UTC", now), { name: "Backups", light: "wait", text: "None yet. Set them up in Mayfly's Settings." });
    assert.deepEqual(backupCheck(ended("2026-12-02T02:07:00Z", null), "UTC", now), { name: "Backups", light: "ok", text: "Last done 2026-12-02." });
    assert.equal(backupCheck(ended("2026-12-01T17:10:00Z", null), "Asia/Tokyo", now).text, "Last done 2026-12-02.");
    assert.equal(backupCheck(ended("2026-12-02T02:07:00Z", null), "Mars/Base", now).text, "Last done 2026-12-02.");
    assert.deepEqual(backupCheck(ended("2026-11-28T02:07:00Z", null), "UTC", now), { name: "Backups", light: "wait", text: "None since 2026-11-28." });
    const failed = backupCheck(ended("2026-12-02T02:07:00Z", "Fatal: \x1b[2J the keys were refused"), "UTC", now);
    assert.deepEqual(failed, { name: "Backups", light: "bad", text: "The last one failed. See Mayfly's Settings." });
    for (const garbled of ["", "{", "null", "[]", '{"at":"today","problem":null}', '{"at":1e99,"problem":null}']) assert.equal(backupCheck(garbled, "UTC", now).light, "wait", garbled);
  });

  it("says how this boot's health check went", () => {
    assert.equal(healthCheck("active").light, "ok");
    assert.equal(healthCheck("failed").light, "bad");
    assert.equal(healthCheck("activating").light, "wait");
  });

  it("names the channel and when its image was built, and an update that waits for the night", () => {
    const booted = { status: { booted: { image: { image: { image: "ghcr.io/mayfly-labs/pond:stable" }, timestamp: "2026-11-30T20:01:02Z" } }, staged: null } };

    assert.deepEqual(updatesCheck(booted, null), { name: "Updates", light: "ok", text: "stable, built 2026-11-30." });
    assert.deepEqual(updatesCheck({ status: { ...booted.status, staged: {} } }, "03:00 UTC"), { name: "Updates", light: "wait", text: "stable, built 2026-11-30. An update waits for 03:00 UTC." });
    assert.equal(timeOfDay("Wed 2026-12-02 03:00:00 UTC"), "03:00 UTC");
  });

  it("doesn't say the Pond is up to date when it can't tell what it runs, or its last look for an update failed", () => {
    const booted = { status: { booted: { image: { image: { image: "ghcr.io/mayfly-labs/pond:stable" }, timestamp: "2026-11-30T20:01:02Z" } }, staged: null } };

    assert.equal(updatesCheck({}, null).light, "wait");
    assert.equal(updatesCheck(booted, null, "exit-code").light, "wait");
    assert.match(updatesCheck(booted, null, "exit-code").text, /Last check failed/);
    assert.equal(updatesCheck(booted, null, "success").light, "ok");
    assert.equal(timeOfDay("n/a"), null);
  });

  it("warns as the disk fills", () => {
    assert.deepEqual(diskCheck(27e9, 32e9), { name: "Disk", light: "ok", text: "27 GB free of 32 GB." });
    assert.equal(diskCheck(4e9, 32e9).light, "wait");
    assert.equal(diskCheck(1e9, 32e9).light, "bad");
  });

  it("finds the address on the home network, not loopback's or Tailscale's", () => {
    const address = (address: string, internal = false) => ({ address, family: "IPv4" as const, internal, netmask: "", mac: "", cidr: null });

    assert.equal(homeAddress({ lo: [address("127.0.0.1", true)], tailscale0: [address("100.64.0.1")], enp0s3: [address("192.168.1.23")] }), "192.168.1.23");
    assert.equal(homeAddress({ lo: [address("127.0.0.1", true)] }), null);
  });
});
