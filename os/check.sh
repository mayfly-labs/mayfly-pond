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

step "The image builds and passes bootc's lint"
podman build --quiet --build-arg REVISION="$(git -C "$ROOT" rev-parse HEAD)" --tag "$IMAGE" "$ROOT/os"

step "The image follows policy"
base="$(awk '$1 == "FROM" { print $2 }' "$ROOT/os/Containerfile")"
node "$ROOT/policy/image-facts.ts" "$IMAGE" "$base" >"$work/facts.json"
conftest test --namespace image --policy "$ROOT/policy" "$work/facts.json"

# The base is pinned, so its packages age. This fails once one of them has a fix the image lacks: time for a newer base.
step "The image lacks no important security update"
podman run --rm --entrypoint dnf "$IMAGE" --quiet check-upgrade --security --advisory-severities=critical,important
echo "none pending"
