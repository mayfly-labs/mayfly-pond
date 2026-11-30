#!/usr/bin/env bash
# Proves the Pond's image meets the policies in policy/: the policies pass their own tests, the Containerfile follows
# them, the image builds and passes bootc's lint, the image follows them too, and it lacks no important security update
# Fedora has published. Run it with `pixi run check-image`.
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
