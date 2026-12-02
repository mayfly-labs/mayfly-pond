import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { validZone } from "../rootfs/usr/lib/pond/timezone-rules.mts";

describe("which time zone names a Pond takes from a phone", () => {
  it("takes the names in the database, with or without a region, and as the phone says them", () => {
    for (const name of ["UTC", "Europe/Lisbon", "Asia/Tokyo", "America/Argentina/Buenos_Aires", "America/Port-au-Prince", "Etc/GMT+5", "Etc/GMT-14"]) {
      assert.equal(validZone(name), name, name);
    }
    assert.equal(validZone("  Europe/Lisbon\n"), "Europe/Lisbon");
  });

  it("takes nothing that could name a file elsewhere, a command, or what isn't text", () => {
    for (const bad of ["", "../etc/passwd", "/etc/passwd", "Europe/../../etc/passwd", "Europe/Lisbon/", ".hidden", "Europe//Lisbon", "A/B/C/D", "a b", "Europe/Lisbon;reboot", "$(reboot)", "Europe\\Lisbon", "Europe/Lisbon\0", "x".repeat(65), "-rf", "1UTC"]) {
      assert.equal(validZone(bad), undefined, JSON.stringify(bad));
    }
    for (const bad of [undefined, null, 7, {}, ["UTC"], true]) assert.equal(validZone(bad), undefined);
  });
});
