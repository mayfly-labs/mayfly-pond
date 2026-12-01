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

# Mayfly's CI says which Podman its integration tests ran on, at the commit its image was built from. A Pond ships no other.
step "The image's Podman is the one its Mayfly was tested on"
podman pull --quiet "$mayfly" >/dev/null
label() { podman image inspect --format "{{index .Labels \"org.opencontainers.image.$1\"}}" "$mayfly"; }
repository="$(label source)"
revision="$(label revision)"
if [[ "$repository" != "https://github.com/$MAYFLY_REPOSITORY" ]]; then
  echo "The Mayfly image says it comes from ${repository:-nowhere}, not https://github.com/$MAYFLY_REPOSITORY."
  exit 1
fi
tested="$(curl --fail --silent --show-error "${repository/github.com/raw.githubusercontent.com}/$revision/.github/workflows/ci.yml" |
  sed --quiet --regexp-extended 's|.*quay\.io/podman/stable:v([0-9.]+)@sha256:.*|\1|p')"
ours="$(podman run --rm --entrypoint rpm "$IMAGE" --query --queryformat '%{VERSION}' podman)"
if ! grep --quiet --line-regexp --fixed-strings "$ours" <<<"$tested"; then
  echo "The Pond has Podman $ours, and Mayfly at $revision was tested on: ${tested:-no Podman this check can read}."
  echo "Move Mayfly's tests to Podman $ours, then pin here the Mayfly image its CI publishes."
  exit 1
fi
echo "Podman $ours"
