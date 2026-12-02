import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { imagesIn, MAX_IMAGES } from "../rootfs/usr/lib/pond/prepull-rules.mts";

const digest = "a".repeat(64);
const RUNTIME = `ghcr.io/jgalego/mayfly-runtime@sha256:${digest}`;
const DEX = `ghcr.io/dexidp/dex:v2.46.1@sha256:${digest}`;
const PROXY = `quay.io/oauth2-proxy/oauth2-proxy:v7.15.6@sha256:${digest}`;

describe("which images a Pond pulls before it switches to a new Mayfly", () => {
  it("takes the images Mayfly pins today, each by digest, once", () => {
    assert.deepEqual(imagesIn(JSON.stringify([RUNTIME, DEX, PROXY, DEX])), { images: [RUNTIME, DEX, PROXY] });
    assert.deepEqual(imagesIn("[]"), { images: [] });
    assert.deepEqual(imagesIn(`["localhost:5000/team/app@sha256:${digest}"]`), { images: [`localhost:5000/team/app@sha256:${digest}`] });
  });

  it("takes nothing that is not a reference pinned by digest, or that Podman could read as something else", () => {
    for (const bad of [
      "ghcr.io/dexidp/dex:v2.46.1",
      "ghcr.io/dexidp/dex",
      `--root=/tmp/x/dex@sha256:${digest}`,
      `-v/etc:/x/dex@sha256:${digest}`,
      `docker://ghcr.io/x/y@sha256:${digest}`,
      `dir:/etc/x@sha256:${digest}`,
      `oci-archive:/tmp/x.tar@sha256:${digest}`,
      `ghcr.io/x/y@sha256:${"a".repeat(63)}`,
      `ghcr.io/x/y@sha512:${"a".repeat(64)}`,
      `ghcr.io/x/y@sha256:${"A".repeat(64)}`,
      `ghcr.io/x/../y@sha256:${digest}`,
      `ghcr.io/x/y z@sha256:${digest}`,
      `ghcr.io/x/y;reboot@sha256:${digest}`,
      `y@sha256:${digest}`,
      "",
    ]) {
      assert.ok("problem" in imagesIn(JSON.stringify([RUNTIME, bad])), JSON.stringify(bad));
    }
    for (const bad of [7, null, ["x"], { image: RUNTIME }]) assert.ok("problem" in imagesIn(JSON.stringify([bad])));
  });

  it("takes only a list, of a few", () => {
    assert.deepEqual(imagesIn("not json"), { problem: "images.json is not JSON" });
    assert.deepEqual(imagesIn("{}"), { problem: "images.json is not a list" });
    assert.deepEqual(imagesIn("null"), { problem: "images.json is not a list" });
    assert.ok("problem" in imagesIn(JSON.stringify(Array.from({ length: MAX_IMAGES + 1 }, (_, n) => `ghcr.io/x/y${n}@sha256:${digest}`))));
  });
});
