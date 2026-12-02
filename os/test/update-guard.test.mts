import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { digestOf, parseFailed, remember, REMEMBERED, stagedHasFailed } from "../rootfs/usr/lib/pond/update-guard.mts";
import { updatesCheck } from "../rootfs/usr/lib/pond/screen-view.mts";

const digest = (n: number) => `sha256:${n.toString(16).padStart(64, "0")}`;
const status = (booted?: string, staged?: string) => ({ status: { booted: booted === undefined ? null : { image: { imageDigest: booted } }, staged: staged === undefined ? null : { image: { imageDigest: staged } } } });

describe("which images failed on this Pond", () => {
  it("reads the digest of the booted image and of the staged one from bootc, and nothing that isn't a digest", () => {
    assert.equal(digestOf(status(digest(1), digest(2)), "booted"), digest(1));
    assert.equal(digestOf(status(digest(1), digest(2)), "staged"), digest(2));
    assert.equal(digestOf(status(digest(1)), "staged"), undefined);
    assert.equal(digestOf(status("latest"), "booted"), undefined);
    assert.equal(digestOf({}, "booted"), undefined);
  });

  it("remembers each failed image once, and no more than the newest few", () => {
    assert.deepEqual(remember([digest(1)], digest(1)), [digest(1)]);
    assert.deepEqual(remember([digest(1), digest(2)], digest(1)), [digest(2), digest(1)]);
    let failed: string[] = [];
    for (let n = 1; n <= REMEMBERED + 5; n++) failed = remember(failed, digest(n));
    assert.equal(failed.length, REMEMBERED);
    assert.equal(failed.at(-1), digest(REMEMBERED + 5));
    assert.equal(failed.includes(digest(1)), false);
  });

  it("reads its file as digests a line, leaving out whatever else is in it", () => {
    assert.deepEqual(parseFailed(`${digest(1)}\n\nnot a digest\n  ${digest(2)}  \n`), [digest(1), digest(2)]);
    assert.deepEqual(parseFailed(""), []);
  });

  it("skips a staged image that failed before, and no other, and lets an update go on when bootc says nothing is staged", () => {
    assert.equal(stagedHasFailed(status(digest(1), digest(2)), [digest(2)]), true);
    assert.equal(stagedHasFailed(status(digest(1), digest(3)), [digest(2)]), false);
    assert.equal(stagedHasFailed(status(digest(1)), [digest(1), digest(2)]), false);
    assert.equal(stagedHasFailed({}, [digest(2)]), false);
  });

  it("tells on the screen that an update is skipped because it failed here before", () => {
    const booted = { status: { booted: { image: { image: { image: "ghcr.io/mayfly-labs/pond:stable" }, timestamp: "2026-11-30T20:01:02Z" } }, staged: { image: { imageDigest: digest(2) } } } };

    assert.match(updatesCheck(booted, "03:00 UTC", "success", true).text, /skipping an update that failed on this Pond before/);
    assert.match(updatesCheck(booted, "03:00 UTC", "success", false).text, /an update waits for 03:00 UTC/);
  });
});
