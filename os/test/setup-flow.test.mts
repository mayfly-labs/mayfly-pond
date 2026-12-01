import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { LOCKED_MS, setupFlow, WRONG_CODES, type Mayfly, type TailnetState } from "../rootfs/usr/lib/pond/setup-flow.mts";
import { tailnetState } from "../rootfs/usr/lib/pond/tailnet.mts";

const CODE = "K7QM-2XRV-9PDW-T4HB";
const JOINED: TailnetState = { joined: true, account: "you@example.com", host: "pond.tail1a2b.ts.net", https: true, keyExpires: false };

function setUp(net: TailnetState = { joined: false, loginUrl: null }, mayfly: Partial<Mayfly> = {}) {
  let clock = 0;
  const calls: string[] = [];
  const tailnet = {
    state: net,
    async join() {
      calls.push("join");
    },
    async leave() {
      calls.push("leave");
      tailnet.state = { joined: false, loginUrl: null };
    },
  };
  const flow = setupFlow(CODE, {
    tailnet: { state: async () => tailnet.state, join: tailnet.join, leave: tailnet.leave },
    mayfly: { ownerPairing: async () => ({ url: "https://pond.tail1a2b.ts.net:38099/#pair=code", expires: clock + 300_000 }), ownerPaired: async () => false, ...mayfly },
    now: () => clock,
  });
  return { flow, calls, tailnet, tick: (ms: number) => void (clock += ms) };
}

describe("setup's code", () => {
  it("gives whoever brings it a token, however they type it, and the token before stops working", () => {
    const { flow } = setUp();

    const first = flow.enter(CODE);
    const second = flow.enter(" k7qm 2xrv-9pdw t4hb ");

    assert.ok("token" in first && "token" in second);
    assert.equal(flow.allows(first.token), false);
    assert.equal(flow.allows(second.token), true);
    assert.equal(flow.allows(undefined), false);
  });

  it("stops listening to wrong codes for a minute after five of them, and never to the right one", () => {
    const { flow, tick } = setUp();

    for (let tried = 1; tried < WRONG_CODES; tried++) assert.deepEqual(flow.enter("WRONG"), { refused: "wrong" });
    flow.enter("WRONG");

    assert.deepEqual(flow.enter("WRONG"), { refused: "locked", retryIn: LOCKED_MS });
    // Whoever else is on the home network can keep wrong codes coming, and never keep the owner out.
    assert.ok("token" in flow.enter(CODE));
    assert.deepEqual(flow.enter("WRONG"), { refused: "wrong" });
    tick(LOCKED_MS);
    assert.deepEqual(flow.enter("WRONG"), { refused: "wrong" });
  });
});

describe("setup's steps", () => {
  it("starts signing the box in to Tailscale, and shows the link once Tailscale has one", async () => {
    const { flow, calls, tailnet } = setUp();

    assert.deepEqual(await flow.step(), { step: "join", loginUrl: null });
    tailnet.state = { joined: false, loginUrl: "https://login.tailscale.com/a/abc" };

    assert.deepEqual(await flow.step(), { step: "join", loginUrl: "https://login.tailscale.com/a/abc" });
    assert.deepEqual(calls, ["join"]);
  });

  it("asks whose tailnet it joined, and leaves one that isn't the owner's", async () => {
    const { flow, calls } = setUp(JOINED);

    assert.deepEqual(await flow.step(), { step: "confirm", account: "you@example.com" });
    await flow.confirm(false);

    assert.deepEqual(calls, ["leave"]);
    assert.equal((await flow.step()).step, "join");
  });

  it("waits for HTTPS, then for the box's key to stop expiring, then gives the link that pairs the owner's device", async () => {
    const { flow, tailnet } = setUp({ ...JOINED, https: false, keyExpires: true });
    await flow.confirm(true);

    assert.deepEqual(await flow.step(), { step: "https" });
    tailnet.state = { ...JOINED, keyExpires: true };
    assert.deepEqual(await flow.step(), { step: "expiry" });
    tailnet.state = JOINED;

    assert.deepEqual(await flow.step(), { step: "pair", url: "https://pond.tail1a2b.ts.net:38099/#pair=code", keyExpires: false });
  });

  it("goes on with a key that expires when the owner says so, and asks again if the box leaves the tailnet", async () => {
    const { flow, tailnet } = setUp({ ...JOINED, keyExpires: true });
    await flow.confirm(true);

    assert.deepEqual(await flow.step(), { step: "expiry" });
    flow.keepExpiry();
    assert.deepEqual(await flow.step(), { step: "pair", url: "https://pond.tail1a2b.ts.net:38099/#pair=code", keyExpires: true });

    await flow.confirm(false);
    tailnet.state = { ...JOINED, keyExpires: true };
    await flow.confirm(true);
    assert.deepEqual(await flow.step(), { step: "expiry" });
  });

  it("swaps a pairing link about to expire for a new one, and keeps one that's fresh", async () => {
    let offered = 0;
    const { flow, tick } = setUp(JOINED, { ownerPairing: async () => ({ url: `https://pond/#pair=${++offered}`, expires: 300_000 }) });
    await flow.confirm(true);

    await flow.step();
    tick(200_000);
    await flow.step();
    tick(60_000);
    const step = await flow.step();

    assert.deepEqual(step, { step: "pair", url: "https://pond/#pair=2", keyExpires: false });
  });

  it("says what stands in the way when Mayfly can't give a link yet", async () => {
    const { flow } = setUp(JOINED, { ownerPairing: async () => ({ problem: "Mayfly is starting so wait a moment" }) });
    await flow.confirm(true);

    assert.deepEqual(await flow.step(), { step: "pair", url: null, keyExpires: false, problem: "Mayfly is starting so wait a moment" });
  });

  it("is done once a device of the owner's has paired, and links to Mayfly's page without the spent code", async () => {
    let paired = false;
    const { flow } = setUp(JOINED, { ownerPaired: async () => paired });
    await flow.confirm(true);
    await flow.step();
    paired = true;

    assert.deepEqual(await flow.step(), { step: "done", host: "pond.tail1a2b.ts.net", page: "https://pond.tail1a2b.ts.net:38099/" });
  });

  it("is done without a link when setup started again after the owner paired, as it never showed one", async () => {
    const { flow } = setUp(JOINED, { ownerPaired: async () => true });
    await flow.confirm(true);

    assert.deepEqual(await flow.step(), { step: "done", host: "pond.tail1a2b.ts.net", page: null });
  });

  it("asks again when the box finds itself on another tailnet", async () => {
    const { flow, tailnet } = setUp(JOINED);
    await flow.confirm(true);
    tailnet.state = { ...JOINED, account: "someone@example.com" };

    assert.deepEqual(await flow.step(), { step: "confirm", account: "someone@example.com" });
  });
});

describe("when setup has run its course", () => {
  it("is not before the owner says the tailnet is theirs, however paired Mayfly says the box is", async () => {
    const { flow, calls } = setUp(JOINED, { ownerPaired: async () => true });

    assert.equal(await flow.finished(), false);
    await flow.confirm(true);
    assert.equal(await flow.finished(), true);
    assert.deepEqual(calls, []);
  });

  it("is when the owner's device has paired on their tailnet, and not while HTTPS, or a key that expires, is yet to be dealt with", async () => {
    let paired = false;
    const { flow, tailnet } = setUp({ ...JOINED, https: false, keyExpires: true }, { ownerPaired: async () => paired });
    await flow.confirm(true);
    paired = true;

    assert.equal(await flow.finished(), false);
    tailnet.state = { ...JOINED, keyExpires: true };
    assert.equal(await flow.finished(), false);
    flow.keepExpiry();
    assert.equal(await flow.finished(), true);
  });

  it("is not on another tailnet than the one the owner said was theirs, and changes nothing by asking", async () => {
    const { flow, tailnet, calls } = setUp(JOINED, { ownerPaired: async () => true });
    await flow.confirm(true);
    tailnet.state = { ...JOINED, account: "someone@example.com" };

    assert.equal(await flow.finished(), false);
    assert.deepEqual(calls, []);
  });
});

describe("what Tailscale says", () => {
  it("is a box on no tailnet yet, with the link that signs it in once there is one", () => {
    assert.deepEqual(tailnetState({ BackendState: "NeedsLogin" }), { joined: false, loginUrl: null });
    assert.deepEqual(tailnetState({ BackendState: "NeedsLogin", AuthURL: "https://login.tailscale.com/a/abc" }), { joined: false, loginUrl: "https://login.tailscale.com/a/abc" });
    assert.deepEqual(tailnetState({}), { joined: false, loginUrl: null });
  });

  it("is a box on the tailnet of the account that signed it in, with its name, whether it has HTTPS, and whether its key expires", () => {
    const status = { BackendState: "Running", Self: { DNSName: "pond.tail1a2b.ts.net.", UserID: 42, KeyExpiry: "2027-05-29T10:00:00Z" }, User: { "42": { LoginName: "you@example.com" } }, CertDomains: ["pond.tail1a2b.ts.net"] };

    assert.deepEqual(tailnetState(status), { joined: true, account: "you@example.com", host: "pond.tail1a2b.ts.net", https: true, keyExpires: true });
    assert.deepEqual(tailnetState({ ...status, CertDomains: null, Self: { DNSName: "pond.tail1a2b.ts.net.", UserID: 42 } }), { joined: true, account: "you@example.com", host: "pond.tail1a2b.ts.net", https: false, keyExpires: false });
  });

  it("takes a key with no date, or Go's zero time, for one that doesn't expire", () => {
    const status = { BackendState: "Running", Self: { DNSName: "pond.tail1a2b.ts.net.", UserID: 42 }, User: { "42": { LoginName: "you@example.com" } }, CertDomains: ["pond.tail1a2b.ts.net"] };

    for (const KeyExpiry of ["", "0001-01-01T00:00:00Z"]) {
      assert.equal((tailnetState({ ...status, Self: { ...status.Self, KeyExpiry } }) as { keyExpires: boolean }).keyExpires, false);
    }
  });
});
