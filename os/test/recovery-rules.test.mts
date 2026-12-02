import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { AFTER_MS, decide, type Seen } from "../rootfs/usr/lib/pond/recovery-rules.mts";

const NONE: Seen = { signedOutSince: null };
const SIGNED_OUT = { BackendState: "NeedsLogin" };

describe("when a Pond opens its page for the recovery code", () => {
  it("is not before setup is done, which has a page of its own", () => {
    assert.deepEqual(decide(SIGNED_OUT, false, { signedOutSince: 0 }, 10 * AFTER_MS), { seen: NONE, open: false });
  });

  it("is only once Tailscale has said the box is signed out for the whole wait, and not at the first sign", () => {
    const first = decide(SIGNED_OUT, true, NONE, 1000);
    assert.deepEqual(first, { seen: { signedOutSince: 1000 }, open: false });

    const almost = decide(SIGNED_OUT, true, first.seen, 1000 + AFTER_MS - 1);
    assert.equal(almost.open, false);
    assert.deepEqual(decide(SIGNED_OUT, true, almost.seen, 1000 + AFTER_MS), { seen: { signedOutSince: 1000 }, open: true });
  });

  it("is never for a Pond that is running, starting, stopped, or that Tailscale doesn't answer for, and the wait starts again after", () => {
    for (const BackendState of ["Running", "Starting", "NoState", "Stopped", "NeedsMachineAuth", undefined]) {
      assert.deepEqual(decide(BackendState === undefined ? {} : { BackendState }, true, { signedOutSince: 0 }, 10 * AFTER_MS), { seen: NONE, open: false }, String(BackendState));
    }
    assert.deepEqual(decide(undefined, true, { signedOutSince: 0 }, 10 * AFTER_MS), { seen: NONE, open: false });
  });

  it("closes again once the Pond is back, and takes a wait of its own from the test's setting", () => {
    assert.equal(decide(SIGNED_OUT, true, { signedOutSince: 0 }, 5000, 5000).open, true);
    assert.equal(decide({ BackendState: "Running" }, true, { signedOutSince: 0 }, 10 * AFTER_MS).open, false);
  });
});
