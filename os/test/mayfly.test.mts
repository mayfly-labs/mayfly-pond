import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mayflyAt, pairingFrom } from "../rootfs/usr/lib/pond/mayfly.mts";

const LINK = { url: "https://pond.tail1a2b.ts.net:38099/#pair=code", expires: 1_800_000_000_000 };

/** Mayfly's socket, with what it says to each request. Calls the test with a Mayfly to ask. */
async function onSocket(answers: Record<string, string>, test: (mayfly: ReturnType<typeof mayflyAt>) => Promise<void>) {
  const dir = mkdtempSync(join(tmpdir(), "pond-mayfly-"));
  const socket = join(dir, "control.sock");
  const server = createServer((request, response) => {
    const answer = answers[`${request.method} ${request.url}`];
    if (answer === undefined) return void response.writeHead(404).end();
    response.writeHead(200, { "content-type": "application/json" }).end(answer);
  });
  await new Promise<void>((resolve) => server.listen(socket, resolve));
  try {
    await test(mayflyAt(socket));
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()).closeAllConnections());
    rmSync(dir, { recursive: true });
  }
}

describe("what Mayfly says to setup", () => {
  it("gives the owner's pairing link, and whether a device of theirs has paired", async () => {
    await onSocket({ "POST /owner-pairing": JSON.stringify(LINK), "GET /owner-paired": '{"paired":true}' }, async (mayfly) => {
      assert.deepEqual(await mayfly.ownerPairing(), LINK);
      assert.equal(await mayfly.ownerPaired(), true);
    });
    await onSocket({ "GET /owner-paired": '{"paired":false}' }, async (mayfly) => assert.equal(await mayfly.ownerPaired(), false));
  });

  it("says what stands in the way, in Mayfly's words, or that it is starting when it says nothing sensible", async () => {
    await onSocket({ "POST /owner-pairing": '{"problem":"Add a model first"}' }, async (mayfly) => assert.deepEqual(await mayfly.ownerPairing(), { problem: "Add a model first" }));
    for (const answer of ["not json", "null", "[]", '{"url":"not a link","expires":1}', '{"url":"https://pond/","expires":"soon"}', '{"url":"https://pond/"}', "{}"]) {
      await onSocket({ "POST /owner-pairing": answer, "GET /owner-paired": answer }, async (mayfly) => {
        assert.deepEqual(await mayfly.ownerPairing(), { problem: "Mayfly is starting so wait a moment" }, answer);
        assert.equal(await mayfly.ownerPaired(), false, answer);
      });
    }
  });

  it("asks Mayfly whether a code is the owner's recovery code, which says only when it is", async () => {
    const dir = mkdtempSync(join(tmpdir(), "pond-mayfly-"));
    const socket = join(dir, "control.sock");
    const asked: string[] = [];
    const server = createServer((request, response) => {
      let text = "";
      request.on("data", (chunk: Buffer) => (text += chunk.toString("utf8")));
      request.on("end", () => {
        asked.push(`${request.method} ${request.url} ${request.headers["content-type"]} ${text}`);
        const { code } = JSON.parse(text) as { code: string };
        response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ works: code === "RIGHT" }));
      });
    });
    await new Promise<void>((resolve) => server.listen(socket, resolve));
    try {
      const mayfly = mayflyAt(socket);
      assert.equal(await mayfly.recoveryWorks("RIGHT"), true);
      assert.equal(await mayfly.recoveryWorks("WRONG"), false);
      assert.deepEqual(asked, ['POST /recovery-works application/json {"code":"RIGHT"}', 'POST /recovery-works application/json {"code":"WRONG"}']);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()).closeAllConnections());
      rmSync(dir, { recursive: true });
    }
    assert.equal(await mayflyAt(join(tmpdir(), "pond-no-such-socket")).recoveryWorks("RIGHT"), false);
  });

  it("is starting, as far as setup can tell, when nothing is on the socket", async () => {
    const mayfly = mayflyAt(join(tmpdir(), "pond-no-such-socket"));

    assert.deepEqual(await mayfly.ownerPairing(), { problem: "Mayfly is starting so wait a moment" });
    assert.equal(await mayfly.ownerPaired(), false);
  });

  it("takes a link only with a real address and a real time to expire at", () => {
    assert.deepEqual(pairingFrom(LINK), LINK);
    assert.equal(pairingFrom({ ...LINK, expires: Number.NaN }), undefined);
    assert.equal(pairingFrom({ ...LINK, expires: Number.POSITIVE_INFINITY }), undefined);
    assert.equal(pairingFrom({ ...LINK, url: "" }), undefined);
  });
});
