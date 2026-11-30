# Shared by the scripts here. Each runs again inside a container that has QEMU, so the host needs only Podman and
# /dev/kvm, and nothing needs root.
# shellcheck shell=bash

VM="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly VM
# Where the disks are kept. Inside the container this is /out.
readonly OUT="${POND_OUT:-$VM/../out}"

# More options for Podman, for a script that needs them when it runs again inside the container.
ENTER_WITH=()

inside() { [[ -e /run/.containerenv ]]; }

# Runs the calling script again inside the container. It may set up a network of its own there, and nowhere else.
enter() {
  mkdir -p "$OUT"
  podman build --quiet --tag localhost/pond-vm "$VM" >/dev/null
  exec podman run --rm --security-opt label=disable --device /dev/kvm --device /dev/net/tun \
    --cap-add NET_ADMIN,NET_RAW --sysctl net.ipv4.ip_forward=1 "${ENTER_WITH[@]}" \
    --volume "$VM:/vm:ro" --volume "$OUT:/out" localhost/pond-vm "/vm/$(basename "$0")" "$@"
}

die() {
  echo "$*" >&2
  exit 1
}
