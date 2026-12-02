import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { chosen, confirmed, COPY_HOME, described, offered, sameDisk, screens, sizeText, steps, UPDATES, WORD, type Disk } from "../rootfs/usr/lib/pond/installer-rules.mts";

const disk = (over: Record<string, unknown>): Record<string, unknown> => ({ name: "nvme0n1", path: "/dev/nvme0n1", size: 256_060_514_304, model: "Samsung SSD 970", tran: "nvme", rm: false, ro: false, type: "disk", fstype: null, mountpoints: [null], ...over });
const lsblk = (...blockdevices: Record<string, unknown>[]): string => JSON.stringify({ blockdevices });
const paths = (text: string): string[] => offered(text).map((found) => found.path);
const SSD: Disk = { path: "/dev/nvme0n1", size: 256_060_514_304, model: "Samsung SSD 970", holds: "looks empty" };

describe("which disks the installer offers", () => {
  it("offers the disks inside the computer, in order", () => {
    assert.deepEqual(paths(lsblk(disk({ name: "sdb", path: "/dev/sdb", tran: "sata" }), disk({}), disk({ name: "mmcblk0", path: "/dev/mmcblk0", tran: "mmc", size: 31_268_536_320 }))), ["/dev/mmcblk0", "/dev/nvme0n1", "/dev/sdb"]);
  });

  it("never offers a USB or removable disk, so neither the stick nor a drive of backups can be erased", () => {
    assert.deepEqual(paths(lsblk(disk({ path: "/dev/sda", tran: "usb" }), disk({ path: "/dev/sdb", tran: "sata", rm: true }), disk({ path: "/dev/sdc", tran: "sata", rm: "1" }))), []);
  });

  it("never offers a disk with anything of its own in use, however deep", () => {
    const booted = disk({ path: "/dev/sda", tran: "sata", children: [{ path: "/dev/sda1", type: "part", mountpoints: [null] }, { path: "/dev/sda3", type: "part", mountpoints: ["/sysroot", "/etc"] }] });
    const nested = disk({ path: "/dev/sdb", tran: "sata", children: [{ path: "/dev/sdb1", type: "part", mountpoints: [null], children: [{ path: "/dev/mapper/a", type: "lvm", mountpoints: ["[SWAP]"] }] }] });

    assert.deepEqual(paths(lsblk(booted, nested, disk({}))), ["/dev/nvme0n1"]);
  });

  it("offers nothing too small, read only, or not a disk at all", () => {
    assert.deepEqual(paths(lsblk(disk({ size: 16e9 }), disk({ ro: true }), disk({ type: "rom" }), disk({ path: "/dev/zram0", size: 64e9 }), disk({ path: "/dev/loop0", type: "loop" }))), []);
    assert.deepEqual(offered('{"blockdevices":[]}'), []);
  });

  it("says what is on each, so its owner knows it", () => {
    const holds = (over: Record<string, unknown>): string | undefined => offered(lsblk(disk(over)))[0]?.holds;

    assert.equal(holds({}), "looks empty");
    assert.equal(holds({ fstype: "ext4" }), "holds files");
    assert.equal(holds({ children: [{ fstype: "ext4", mountpoints: [null] }] }), "1 partition");
    assert.equal(holds({ children: [{ fstype: "vfat", mountpoints: [null] }, { fstype: "ntfs", mountpoints: [null] }] }), "2 partitions, with Windows file systems");
  });

  it("shows nothing a disk says of itself that could redraw the screen", () => {
    assert.equal(offered(lsblk(disk({ model: "\x1b[2JEmpty disk\r\n" })))[0]?.model, "[2JEmpty disk");
    assert.equal(offered(lsblk(disk({ model: null })))[0]?.model, "disk");
  });
});

describe("choosing and confirming", () => {
  it("picks a disk by its number, and nothing else", () => {
    assert.equal(chosen(" 1 ", [SSD]), SSD);
    for (const answer of ["", "0", "2", "1.5", "one", "-1", "1 2", "/dev/nvme0n1"]) assert.equal(chosen(answer, [SSD]), undefined, answer);
  });

  it("takes the word, however it is cased, and nothing short of it", () => {
    assert.ok(confirmed(WORD) && confirmed(" Delete "));
    for (const answer of ["", "y", "yes", "delet", "delete it", "1"]) assert.ok(!confirmed(answer), answer);
  });

  it("is a word typed alike on QWERTY, QWERTZ and AZERTY keyboards", () => {
    assert.doesNotMatch(WORD, /[aqwzym]/);
  });

  it("knows the disk that was chosen from another that took its place", () => {
    assert.ok(sameDisk(SSD, { ...SSD, holds: "1 partition" }));
    assert.ok(!sameDisk(SSD, { ...SSD, size: 1 }) && !sameDisk(SSD, { ...SSD, model: "Other" }));
  });
});

describe("what the installer shows and runs", () => {
  it("says sizes as disks are sold", () => {
    assert.equal(sizeText(256_060_514_304), "256 GB");
    assert.equal(sizeText(2_000_398_934_016), "2 TB");
    assert.equal(sizeText(1_500_000_000_000), "1.5 TB");
  });

  it("names the disk, and says all of it goes, before the word is asked for", () => {
    const shown = screens.confirm(SSD);
    assert.ok(described(SSD).every((line) => shown.includes(line)) && shown.includes("EVERYTHING") && shown.includes(`Type ${WORD}`));
    assert.ok(screens.disks([SSD]).includes("1.  256 GB  Samsung SSD 970\n      nvme0n1: looks empty"));
    assert.ok(screens.disks([]).includes("A USB disk is never offered."));
  });

  it("keeps every screen within 80 columns", () => {
    const long = { ...SSD, model: "M".repeat(40), holds: "12 partitions, with Windows file systems" };
    for (const shown of [screens.disks([long]), screens.confirm(long), screens.working(long), screens.done(), screens.notUefi(), screens.failed(["x".repeat(300)])]) {
      for (const line of shown.split("\n")) assert.ok(line.replace(/\x1b\[[0-9;]*[A-Za-z]/g, "").length <= 80, line);
    }
  });

  it("installs from the Pond's own image, onto the chosen disk alone, with no network, and held to signed updates", () => {
    const install = steps("/dev/nvme0n1").at(-1);

    assert.equal(install?.command, "podman");
    assert.equal(install.args.at(-1), "/dev/nvme0n1");
    assert.ok(install.args.includes("--network=none") && install.args.includes("localhost/bootc") && install.args.includes("--wipe"));
    assert.ok(install.args.includes("--enforce-container-sigpolicy"));
    assert.equal(install.args[install.args.indexOf("--target-imgref") + 1], UPDATES);
    assert.ok(!install.args.includes("--generic-image"));
  });

  it("eases the containers policy for the copy of its own image alone", () => {
    assert.deepEqual(steps("/dev/nvme0n1").map((step) => step.env), [undefined, { HOME: COPY_HOME }, undefined]);
  });
});
