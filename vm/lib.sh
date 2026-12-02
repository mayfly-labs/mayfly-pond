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

# Says something to QEMU's monitor, which listens at /tmp/monitor.
monitor() { printf '%s\n' "$@" | nc --send-only --unixsock /tmp/monitor; }

# Waits for QEMU's monitor to listen, once QEMU has been started.
await_monitor() {
  for _ in $(seq 50); do
    [[ -S /tmp/monitor ]] && return
    sleep 0.2
  done
  die "QEMU's monitor never listened"
}

# What the screen shows now, kept as a picture, and its words as tesseract reads them, run together: it reads words well, and
# may read a space into one, or misread a digit.
look() {
  rm -f "$1"
  monitor "screendump $1"
  sleep 2
  [[ -s "$1" ]] || die "QEMU didn't save the screen"
  tesseract "$1" stdout 2>/dev/null | tr --delete '[:space:]'
}

# A Pond on the home network before setup, whose console is its screen, as the owner finds it: pond.local answers with the setup
# page, and the screen draws itself with a QR code that opens it with a code it takes. Given where to keep the picture of the
# screen, the VM's process and its console's log.
setup_from_the_screen() {
  local picture="$1" vm="$2" log="$3" answered=false waited words="" seen=""
  for waited in $(seq 200); do
    (( waited % 10 == 0 )) && echo "  waiting for pond.local to answer ($((waited * 3))s)"
    if curl --silent --max-time 3 http://pond.local/ | grep --quiet '<title>Set up your Pond</title>'; then
      answered=true
      break
    fi
    kill -0 "$vm" 2>/dev/null || die "QEMU stopped: see out/$log"
    sleep 3
  done
  $answered || die "pond.local didn't answer with the setup page: see out/$log"
  echo "pond.local answers with the setup page"
  # The screen draws itself again, as the console's agetty is told to: the QR code, and the setup page at the box's address on
  # the home network too, which vm/check.sh finds is the right one.
  for _ in $(seq 20); do
    words="$(look "$picture")"
    seen="$(zbarimg --quiet --raw "$picture" 2>/dev/null)" && break
    sleep 3
  done
  echo "out/$picture has what the screen shows"
  # What a phone's camera reads off the screen: the setup page's address, with a code the page takes.
  [[ -n "$seen" ]] || die "The screen never showed a QR code: see out/$picture"
  [[ "$words" == *pond.localdoesn* ]] || die "The screen doesn't show the setup page at its address on the home network: tesseract read $words"
  [[ "$seen" =~ ^http://pond\.local/#([0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){3})$ ]] || die "The screen's QR code says $seen, not where to set the Pond up"
  curl --fail --silent --show-error --data "{\"code\":\"${BASH_REMATCH[1]}\"}" http://pond.local/code | jq --exit-status .token >/dev/null \
    || die "The setup page didn't take the code from the screen's QR code"
  echo "the QR code on the screen opens the setup page with a code it takes"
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
