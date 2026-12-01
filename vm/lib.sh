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

# Runs the calling script again inside the container. It may set up a network of its own there, and nowhere else. On the
# Fedora POND_VM_BASE names, when it names one, as CI does with the newest: quay.io soon forgets the Containerfile's.
enter() {
  local from=()
  [[ -z "${POND_VM_BASE:-}" ]] || from=(--from "$POND_VM_BASE")
  mkdir -p "$OUT"
  podman build --quiet "${from[@]}" --tag localhost/pond-vm "$VM" >/dev/null
  exec podman run --rm --security-opt label=disable --device /dev/kvm --device /dev/net/tun \
    --cap-add NET_ADMIN,NET_RAW --sysctl net.ipv4.ip_forward=1 "${ENTER_WITH[@]}" \
    --volume "$VM:/vm:ro" --volume "$OUT:/out" localhost/pond-vm "/vm/$(basename "$0")" "$@"
}

# Says what a VM's console shows as it shows it, for the lines that match, so a long wait isn't a silent one in CI's log.
# It stops when the VM does.
follow() {
  local log="$1" pattern="$2" vm="$3"
  touch "$log"
  tail --lines 0 --follow=name --retry --pid="$vm" "$log" 2>/dev/null \
    | grep --line-buffered --text --extended-regexp "$pattern" \
    | sed --unbuffered 's/\x1b\[[0-9;]*m//g; s/\r$//; s/^/  | /' &
}

die() {
  echo "$*" >&2
  exit 1
}

# The home network the Pond is checked on.
readonly LAN=192.168.77

# The home network: a bridge the Pond plugs into, with this container as its router, its DHCP and DNS, and the phone.
home_network() {
  ip link add lan type bridge
  ip address add "$LAN.1/24" dev lan
  ip link set lan up
  ip tuntap add dev pond mode tap
  ip link set pond master lan
  ip link set pond up
  nft "add table ip nat; add chain ip nat postrouting { type nat hook postrouting priority srcnat; }; add rule ip nat postrouting ip saddr $LAN.0/24 oifname != lan masquerade"
  dnsmasq --user=root --interface=lan --bind-interfaces --dhcp-range="$LAN.50,$LAN.99,1h" --dhcp-leasefile=/tmp/leases
}

# How a phone finds pond.local: multicast DNS, here through Avahi and the system's resolver.
phone() {
  printf '[server]\nallow-interfaces=lan\nuse-ipv6=no\nenable-dbus=no\n\n[publish]\ndisable-publishing=yes\n' >/etc/avahi/avahi-daemon.conf
  mkdir -p /run/avahi-daemon
  avahi-daemon --daemonize --no-drop-root --no-chroot
  sed --in-place 's/^hosts:.*/hosts: files mdns4_minimal [NOTFOUND=return] dns/' /etc/nsswitch.conf
}
