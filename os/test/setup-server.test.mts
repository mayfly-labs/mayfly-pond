import { after, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { setupFlow, type Mayfly, type TailnetState } from "../rootfs/usr/lib/pond/setup-flow.mts";
import { onTailnet, setupServer } from "../rootfs/usr/lib/pond/setup-server.mts";

const CODE = "K7QM-2XRV-9PDW-T4HB";
const PAGE = new URL("../rootfs/usr/lib/pond/page/", import.meta.url).pathname;
const JOINED: TailnetState = { joined: true, account: "you@example.com", host: "pond.tail1a2b.ts.net", https: true, keyExpires: false };

/** A setup page on a port of its own, with a stand-in for Tailscale and for Mayfly, and how many times it said setup was over. */
async function start(net: TailnetState, mayfly: Partial<Mayfly> = {}, refuse: (address: string | undefined) => boolean = () => false, recovery = false, onTimezone?: (zone: string) => void) {
  const box = { net, paired: false, finished: 0 };
  const flow = setupFlow(recovery ? null : CODE, {
    tailnet: { state: async () => box.net, join: async () => undefined, leave: async () => undefined },
    mayfly: { ownerPairing: async () => ({ url: "https://pond.tail1a2b.ts.net:38099/#pair=code", expires: Date.now() + 300_000 }), ownerPaired: async () => box.paired, recoveryWorks: async (code) => code === "RIGHT", ...mayfly },
  });
  const server: Server = setupServer(flow, { page: PAGE, watchMs: 20, refuse, ...(onTimezone === undefined ? {} : { onTimezone }), onFinished: () => void (box.finished += 1) });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const signIn = async () => ((await (await fetch(`${url}/code`, { method: "POST", body: JSON.stringify({ code: recovery ? "RIGHT" : CODE }) })).json()) as { token: string }).token;
  return { box, url, signIn, stop: () => new Promise<void>((resolve) => server.close(() => resolve()).closeAllConnections()) };
}

const eventually = async (condition: () => boolean) => {
  for (let tried = 0; tried < 100 && !condition(); tried++) await new Promise((resolve) => setTimeout(resolve, 20));
  assert.ok(condition(), "never happened");
};

describe("the setup page's server", () => {
  const stops: (() => Promise<void>)[] = [];
  after(async () => {
    for (const stop of stops) await stop();
  });
  const running = async (...args: Parameters<typeof start>) => {
    const setup = await start(...args);
    stops.push(setup.stop);
    return setup;
  };

  it("serves the page with headers that keep it to itself, and nothing else", async () => {
    const { url } = await running(JOINED);

    const page = await fetch(`${url}/`);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /<title>Set up your Pond<\/title>/);
    assert.match(page.headers.get("content-security-policy") ?? "", /default-src 'self'/);
    assert.equal(page.headers.get("cache-control"), "no-store");
    assert.equal((await fetch(`${url}/etc/passwd`)).status, 404);
    assert.equal((await fetch(`${url}/`, { method: "POST" })).status, 404);
  });

  it("answers nothing at the box's tailnet addresses, which are no business of the page's", async () => {
    const { url } = await running(JOINED, {}, (address) => address === "127.0.0.1");

    assert.equal((await fetch(`${url}/`)).status, 404);
    assert.equal((await fetch(`${url}/code`, { method: "POST", body: JSON.stringify({ code: CODE }) })).status, 404);
    for (const address of ["100.64.0.1", "100.101.102.103", "100.127.255.254", "::ffff:100.100.1.1", "fd7a:115c:a1e0::1", "FD7A:115C:A1E0:ab12::7"]) assert.equal(onTailnet(address), true, address);
    for (const address of ["192.168.1.23", "100.63.255.255", "100.128.0.1", "10.0.0.5", "127.0.0.1", "::ffff:192.168.1.5", "fe80::1", "fd7a:115c:a1e1::1", undefined]) assert.equal(onTailnet(address), false, String(address));
  });

  it("takes the code, and answers nothing else without the token it gives", async () => {
    const { url, signIn } = await running(JOINED);

    assert.equal((await fetch(`${url}/code`, { method: "POST", body: JSON.stringify({ code: "AAAA-BBBB-CCCC-DDDD" }) })).status, 403);
    assert.equal((await fetch(`${url}/code`, { method: "POST", body: "not json" })).status, 400);
    assert.equal((await fetch(`${url}/code`, { method: "POST", body: JSON.stringify({ code: 7 }) })).status, 400);
    for (const [method, path] of [["GET", "/step"], ["POST", "/confirm"], ["POST", "/keep-expiry"]] as const) {
      assert.equal((await fetch(`${url}${path}`, { method })).status, 401, path);
      assert.equal((await fetch(`${url}${path}`, { method, headers: { authorization: "Bearer wrong" } })).status, 401, path);
    }

    const token = await signIn();
    const step = await fetch(`${url}/step`, { headers: { authorization: `Bearer ${token}` } });
    assert.deepEqual(await step.json(), { step: "confirm", account: "you@example.com" });
  });

  it("takes the time zone the owner's phone gives, once they have the token, and nothing that isn't a zone's name", async () => {
    const zones: string[] = [];
    const { url, signIn } = await running(JOINED, {}, () => false, false, (zone) => void zones.push(zone));
    const post = (headers: Record<string, string>, body: string) => fetch(`${url}/timezone`, { method: "POST", headers, body });

    assert.equal((await post({}, JSON.stringify({ timezone: "Asia/Tokyo" }))).status, 401);
    const headers = { authorization: `Bearer ${await signIn()}` };
    assert.equal((await post(headers, JSON.stringify({ timezone: "../../etc/passwd" }))).status, 400);
    assert.equal((await post(headers, JSON.stringify({ timezone: 7 }))).status, 400);
    assert.equal((await post(headers, "not json")).status, 400);
    assert.deepEqual(zones, []);
    assert.equal((await post(headers, JSON.stringify({ timezone: "Asia/Tokyo" }))).status, 204);
    assert.deepEqual(zones, ["Asia/Tokyo"]);
  });

  it("answers a time zone with nothing to do with it, as the recovery page does, and changes none", async () => {
    const { url, signIn } = await running(JOINED, {}, () => false, true);
    const headers = { authorization: `Bearer ${await signIn()}` };

    assert.equal((await fetch(`${url}/timezone`, { method: "POST", headers, body: JSON.stringify({ timezone: "Asia/Tokyo" }) })).status, 204);
  });

  it("takes an owner's word that the tailnet is theirs, and that a key that expires will do", async () => {
    const { url, signIn } = await running({ ...JOINED, keyExpires: true });
    const headers = { authorization: `Bearer ${await signIn()}` };
    const step = async () => (await (await fetch(`${url}/step`, { headers })).json()) as { step: string };

    assert.equal((await fetch(`${url}/confirm`, { method: "POST", headers, body: JSON.stringify({ yours: "yes" }) })).status, 400);
    assert.equal((await fetch(`${url}/confirm`, { method: "POST", headers, body: JSON.stringify({ yours: true }) })).status, 204);
    assert.equal((await step()).step, "expiry");
    assert.equal((await fetch(`${url}/keep-expiry`, { method: "POST", headers })).status, 204);
    assert.equal((await step()).step, "pair");
  });

  it("says setup is over once a device of the owner's has paired, with no one asking the page, and says it once", async () => {
    const { url, signIn, box } = await running(JOINED);
    const headers = { authorization: `Bearer ${await signIn()}` };
    await fetch(`${url}/confirm`, { method: "POST", headers, body: JSON.stringify({ yours: true }) });

    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(box.finished, 0);
    box.paired = true;
    await eventually(() => box.finished > 0);
    await new Promise((resolve) => setTimeout(resolve, 100));

    assert.equal(box.finished, 1);
  });

  it("says which page it is, and as the recovery page takes Mayfly's recovery code, and is over once the box is back, with no one paired", async () => {
    assert.deepEqual(await (await fetch(`${(await running(JOINED)).url}/mode`)).json(), { recovery: false });

    const { url, signIn, box } = await running(JOINED, {}, () => false, true);
    assert.deepEqual(await (await fetch(`${url}/mode`)).json(), { recovery: true });
    assert.equal((await fetch(`${url}/code`, { method: "POST", body: JSON.stringify({ code: CODE }) })).status, 403);
    const headers = { authorization: `Bearer ${await signIn()}` };
    assert.equal(box.finished, 0);
    await fetch(`${url}/confirm`, { method: "POST", headers, body: JSON.stringify({ yours: true }) });
    assert.equal(((await (await fetch(`${url}/step`, { headers })).json()) as { step: string }).step, "done");
    await eventually(() => box.finished > 0);
  });

  it("is not over for a box whose owner hasn't said the tailnet is theirs, and goes on looking after a failed look", async () => {
    let asked = 0;
    const { url, signIn, box } = await running(JOINED, {
      ownerPaired: async () => {
        if (++asked === 1) throw new Error("Mayfly is starting");
        return true;
      },
    });

    box.paired = true;
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(box.finished, 0);
    assert.equal(asked, 0);

    const headers = { authorization: `Bearer ${await signIn()}` };
    await fetch(`${url}/confirm`, { method: "POST", headers, body: JSON.stringify({ yours: true }) });
    await eventually(() => box.finished > 0);
    assert.ok(asked >= 2);
  });
});
