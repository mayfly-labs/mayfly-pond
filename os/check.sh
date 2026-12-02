#!/usr/bin/env bash
# Proves the Pond's image meets the policies in policy/: the policies pass their own tests, the Containerfile follows
# them, the image builds and passes bootc's lint, the image follows them too, it lacks no important security update
# Fedora has published, and its Podman is the one its Mayfly was tested on. Run it with `pixi run check-image`.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
readonly ROOT
readonly IMAGE="${1:-localhost/pond}"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

step() { printf '\n== %s\n' "$1"; }

step "The policies pass their own tests"
opa test "$ROOT/policy"

step "The Containerfile follows policy"
conftest test --parser dockerfile --namespace containerfile --policy "$ROOT/policy" "$ROOT/os/Containerfile"

# CI passes the newest base Fedora has published, as POND_BASE. By hand, the image builds on the one the Containerfile pins.
step "The image builds and passes bootc's lint"
base="${POND_BASE:-$(awk '$1 == "FROM" { print $2 }' "$ROOT/os/Containerfile")}"
podman build --quiet --from "$base" \
  --label "org.opencontainers.image.base.name=${base%@*}" --label "org.opencontainers.image.base.digest=${base#*@}" \
  --build-arg REVISION="$(git -C "$ROOT" rev-parse HEAD)" --tag "$IMAGE" "$ROOT/os"

step "The image follows policy"
node "$ROOT/policy/image-facts.ts" "$IMAGE" "$base" >"$work/facts.json"
# For writing image.rego's list of them: the units packages turn on under usr/lib, which the policy is yet to pin.
node --eval 'for (const f of JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8")).files) if (/^usr\/lib\/systemd\/(system|user)\/[^/]+\.(wants|requires|upholds)\/[^/]+$/.test(f.path)) console.log("STATIC " + f.path.slice("usr/lib/systemd/".length))' "$work/facts.json"
conftest test --namespace image --policy "$ROOT/policy" "$work/facts.json"

# Fedora publishes a fix as a package before it rebuilds the base with it. Until then this fails: try again the next day.
step "The image lacks no important security update"
podman run --rm --entrypoint dnf "$IMAGE" --quiet check-upgrade --security --advisory-severities=critical,important
echo "none pending"

# The Pond runs the Mayfly its Containerfile pins, which only Mayfly's own CI may have built: GitHub's attestation names the
# repository and workflow that built the image, which its own labels can't be trusted to. Needs the gh CLI, signed in.
readonly MAYFLY_REPOSITORY=JGalego/mayfly
mayfly="$(grep --only-matching --extended-regexp 'ghcr\.io/jgalego/mayfly-pond@sha256:[0-9a-f]{64}' "$ROOT/os/Containerfile")"
readonly mayfly

step "The Mayfly it pins was built by Mayfly's own CI"
gh attestation verify "oci://$mayfly" --repo "$MAYFLY_REPOSITORY" >/dev/null
echo "attested by $MAYFLY_REPOSITORY"

# Mayfly's CI puts the Podman its integration tests ran on in a label of the image, which the attestation above vouches for. A Pond
# ships no other.
step "The image's Podman is the one its Mayfly was tested on"
podman pull --quiet "$mayfly" >/dev/null
label() { podman image inspect --format "{{index .Labels \"$1\"}}" "$mayfly"; }
repository="$(label org.opencontainers.image.source)"
if [[ "$repository" != "https://github.com/$MAYFLY_REPOSITORY" ]]; then
  echo "The Mayfly image says it comes from ${repository:-nowhere}, not https://github.com/$MAYFLY_REPOSITORY."
  exit 1
fi
tested="$(label org.mayfly.pond.podman-tested)"
ours="$(podman run --rm --entrypoint rpm "$IMAGE" --query --queryformat '%{VERSION}' podman)"
if [[ "$tested" != "$ours" ]]; then
  echo "The Pond has Podman $ours, and Mayfly at $(label org.opencontainers.image.revision) was tested on: ${tested:-no Podman its image says}."
  echo "Move Mayfly's tests to Podman $ours, then pin here the Mayfly image its CI publishes."
  exit 1
fi
echo "Podman $ours"
