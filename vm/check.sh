#!/usr/bin/env bash
# Boots out/pond.qcow2 on a home network of its own and proves what the design promises of a Pond:
#   - its health check passes, and a pod comes back after a reboot;
#   - before setup, pond.local answers with the setup page, and nothing else on the box can be reached;
#   - once setup is done, nothing on the box can be reached from the home network at all, and so after a reboot;
#   - with 4 GB, a model from Hugging Face runs on it, and nothing more can be reached.
# Three boots: the check inside the Pond waits for word from here, at the home network's router, between steps.
# It keeps a picture of the screen of the Pond once set up, in out/check-screen.ppm. Run it after vm/disk.sh.
set -euo pipefail
# shellcheck source=lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
inside || enter "$@"

cd /out
# The UDP ports a home box might answer on: DNS, DHCP, NTP, NetBIOS, SNMP, IPsec, SSDP, mDNS, LLMNR and Tailscale's own.
readonly UDP_PORTS=53,67,68,123,137,161,500,1900,4500,5353,5355,41641
qemu=""
# Where the console's log stood when the Pond last started, so each step reads only what was said since.
mark=0
trap '[[ -z "$qemu" ]] || kill "$qemu" 2>/dev/null || true' EXIT

step() { printf '\n== %s\n' "$1"; }

# What the check inside the Pond hears when it asks at the router, from here on.
tell_pond() { printf '%s' "$1" >/tmp/word; }

# Says the word to the check inside the Pond, at the router, as plain HTTP: what's been done from outside.
listen_for_pond() {
  : >/tmp/word
  ncat --listen --keep-open "$LAN.1" 8000 --sh-exec "printf 'HTTP/1.0 200 OK\r\nContent-Type: text/plain\r\n\r\n'; cat /tmp/word" &
}

# From here on, each step reads only what the Pond says after this.
said_from_here() { mark="$(wc --lines <console.log)"; }

# Starts the Pond on a copy of its disk, so the disk stays as it was built. The check that runs inside it goes in as
# systemd credentials, through the VM's firmware.
boot() {
  local memory="${1:-2048}"
  [[ -e check.qcow2 ]] || qemu-img create -q -f qcow2 -b pond.qcow2 -F qcow2 check.qcow2
  rm -f /tmp/monitor
  mark="$(wc --lines <console.log)"
  qemu-system-x86_64 -machine q35,accel=kvm -cpu host -smp 2 -m "$memory" -display none \
    -chardev file,id=console,path=console.log,append=on -serial chardev:console \
    -monitor unix:/tmp/monitor,server=on,wait=off \
    -drive if=virtio,file=check.qcow2,cache=unsafe \
    -netdev tap,id=lan,ifname=pond,script=no,downscript=no -device virtio-net-pci,netdev=lan \
    -smbios "type=11,value=io.systemd.credential.binary:systemd.extra-unit.pond-check.service=$(base64 --wrap=0 /vm/pond-check.service)" \
    -smbios "type=11,value=io.systemd.credential.binary:systemd.unit-dropin.multi-user.target~pond-check=$(printf '[Unit]\nWants=pond-check.service\n' | base64 --wrap=0)" \
    -smbios "type=11,value=io.systemd.credential.binary:pond-check=$(base64 --wrap=0 /vm/pond-check.sh)" \
    -smbios "type=11,value=io.systemd.credential.binary:pond-model-check=$(base64 --wrap=0 /vm/model-check.mts)" &
  qemu=$!
  # The Pond coming up, as it does, while the check inside it hasn't yet a word to say.
  follow console.log 'Reached target .*(Network is Online|Multi-User System)|Started .*(firewall|Network Manager|greenboot|Pond|Tailscale)|Reached target .*[Pp]ower|reboot: ' "$qemu"
}

# Presses the power button and waits for the Pond to shut down.
power_off() {
  echo system_powerdown | nc --send-only --unixsock /tmp/monitor
  for _ in $(seq 120); do
    kill -0 "$qemu" 2>/dev/null || break
    sleep 1
  done
  if kill -0 "$qemu" 2>/dev/null; then die "The Pond didn't shut down"; fi
  qemu=""
}

# Waits for a line the check inside the Pond writes to its console.
await() {
  local line="POND-CHECK $1" waited
  for waited in $(seq "${2:-300}"); do
    (( waited % 30 == 0 )) && echo "  waiting for the Pond to say \"$1\" (${waited}s)"
    if grep --quiet --text "POND-CHECK FAILED" console.log; then
      grep --text --before-context 30 "POND-CHECK FAILED" console.log
      die "The check inside the Pond failed"
    fi
    grep --quiet --text --fixed-strings "$line" console.log && return
    kill -0 "$qemu" 2>/dev/null || die "QEMU stopped: see out/console.log"
    sleep 1
  done
  tail --lines 40 console.log
  die "The Pond didn't say \"$1\" in time: see out/console.log"
}

# What the check inside the Pond said since it last started, for the lines that begin this way.
said() { tail --lines "+$((mark + 1))" console.log | grep --text --only-matching "POND-CHECK $1.*" | sed 's/^POND-CHECK //; s/\r$//' | sort --unique || true; }

# The ports of one kind that answer at an address, on one line: "80" or "". UDP ports that stay silent show as
# "open|filtered", and don't count.
open_ports() {
  nmap -n -Pn "$@" -oG - | { grep --only-matching --extended-regexp '[0-9]+/open/' || true; } | cut --delimiter=/ --fields=1 \
    | sort --numeric-sort | paste --serial --delimiters=' '
}

# The TCP ports open at an address, then the UDP ports answering, a line each. The home network is a bridge with nothing
# else on it, so the scans go as fast as the Pond answers, and give up on a silent port soon.
scan() {
  local family=()
  [[ "$1" == *:* ]] && family=(-6)
  open_ports "${family[@]}" -sT -p- --min-rate 20000 --max-retries 1 "$1"
  open_ports "${family[@]}" -sU -p "$UDP_PORTS" --max-retries 1 "$1"
}

# Looks at the Pond from the home network: every TCP port, and the UDP ports above, over IPv4 and IPv6 at once.
reachable() {
  local tcp="$1" udp="$2" address found scans=()
  for address in "$ipv4" "$ipv6"; do
    scan "$address" >"/tmp/scan-${address//[^0-9a-z]/}" &
    scans+=($!)
  done
  wait "${scans[@]}"
  for address in "$ipv4" "$ipv6"; do
    mapfile -t found <"/tmp/scan-${address//[^0-9a-z]/}"
    echo "TCP ports open at $address: ${found[0]:-none}"
    [[ "${found[0]:-}" == "$tcp" ]] || die "Expected ${tcp:-none}"
    echo "UDP ports answering at $address: ${found[1]:-none}"
    [[ "${found[1]:-}" == "$udp" ]] || die "Expected ${udp:-none}"
  done
}

[[ -e pond.qcow2 ]] || die "No out/pond.qcow2: run vm/disk.sh first"
rm -f check.qcow2 console.log
touch console.log
home_network
phone
listen_for_pond

step "The Pond boots, and its health check passes"
boot
await "health check passed"
await "ssh server"
said "health check"
said "network up"
said "mayfly answers"
said "tailscale operator"
said "selinux"
said "ssh server"
said "updates"

step "Updates: a signed image downloads, and no other registry's is taken"
await "pod started" 420
await "updates checked" 900
said "update downloaded"
said "pre-pull"
said "state kept"
said "restic"
said "backups"
said "images from other registries"

step "Before setup, pond.local answers with the setup page"
await "ready before setup" 900
ipv4="$(getent ahostsv4 pond.local | awk 'NR == 1 { print $1 }')"
[[ -n "$ipv4" ]] || die "pond.local didn't resolve"
echo "pond.local is $ipv4"
curl --fail --silent --show-error --max-time 5 http://pond.local/ | grep --only-matching '<title>.*</title>' || die "No setup page at http://pond.local/"
setup_code="$(said "setup code" | awk '{ print $3 }')"
[[ -n "$setup_code" ]] || die "The Pond didn't say its setup code"
screen="$(said "screen shows")"
[[ "$screen" == *" and $ipv4" ]] || die "The screen's address on the home network isn't pond.local's, $ipv4: ${screen:-it said none}"
echo "$screen"
status="$(curl --silent --output /dev/null --write-out '%{http_code}' --data '{"code":"AAAA-BBBB-CCCC-DDDD"}' http://pond.local/code)"
[[ "$status" == 403 ]] || die "A wrong setup code got $status, not 403"
token="$(curl --fail --silent --show-error --data "{\"code\":\"$setup_code\"}" http://pond.local/code | jq --raw-output .token)"
echo "the setup code works once typed, and a wrong one doesn't"
# The phone says where it is, and the Pond's updates switch at 03:00 there. What isn't a zone's name is refused by the page, and a
# name that is one and isn't in the database is ignored by the Pond, which keeps the zone it has.
post_zone() { curl --silent --output /dev/null --write-out '%{http_code}' --header "authorization: Bearer $token" --data "{\"timezone\":\"$1\"}" http://pond.local/timezone; }
[[ "$(post_zone '../../etc/passwd')" == 400 ]] || die "The page took a time zone that is a path"
[[ "$(post_zone Mars/Base)" == 204 ]] || die "The page refused a name that looks like a zone's"
# The last one is the zone: the Pond may take them in turn or only the last, and the first isn't one it can use.
sleep 3
[[ "$(post_zone Asia/Tokyo)" == 204 ]] || die "The page didn't take the phone's time zone"
echo "the page takes the phone's time zone, and refuses what isn't a zone's name"
# The page joins the box to a tailnet as Tailscale's operator, from its sandbox, and passes on the link Tailscale gives.
for _ in $(seq 60); do
  login="$(curl --fail --silent --max-time 5 --header "authorization: Bearer $token" http://pond.local/step | jq --raw-output '.loginUrl // empty')"
  [[ -n "$login" ]] && break
  sleep 2
done
[[ "$login" == https://login.tailscale.com/* ]] || die "The setup page gave no link to sign in to Tailscale"
echo "the setup page offers a link to sign in to Tailscale"
ping -6 -c 2 -q ff02::1%lan >/dev/null || true
ipv6="$(ip -6 neighbour show dev lan | awk '$1 ~ /^fe80:/ { print $1; exit }')%lan"
[[ "$ipv6" != "%lan" ]] || die "The Pond has no IPv6 address on the home network"

step "Before setup, nothing else on the Pond can be reached"
said "listens"
# mDNS answers only on its multicast address (firewalld's mdns service), so a unicast probe to 5353 gets no answer.
# pond.local resolving above is what shows mDNS works.
reachable "80" ""

step "Once setup is done, nothing on the Pond can be reached"
said_from_here
tell_pond scanned
await "setup marked done"
said "timezone"
said "listens"
reachable "" ""
if getent hosts pond.local >/dev/null; then die "pond.local still resolves"; fi
echo "pond.local no longer resolves"

# This Pond joined no tailnet, so it is signed out of Tailscale, as one whose key expired is: it opens its page again, which takes
# the owner's recovery code in place of a setup code. Mayfly says no code is one here, as no device has paired to be given one.
step "A Pond signed out of Tailscale opens its page for the recovery code, and closes it again"
said_from_here
tell_pond recover
await "recovery page open, and the screen says so" 300
said "recovery page"
for _ in $(seq 30); do
  getent ahostsv4 pond.local >/dev/null && break
  sleep 1
done
getent ahostsv4 pond.local >/dev/null || die "pond.local didn't resolve while the recovery page was open"
curl --fail --silent --show-error --max-time 5 http://pond.local/ | grep --only-matching '<title>.*</title>' || die "No page at http://pond.local/ for the recovery code"
[[ "$(curl --fail --silent --max-time 5 http://pond.local/mode | jq --raw-output .recovery)" == true ]] || die "The page isn't the recovery page"
status="$(curl --silent --output /dev/null --write-out '%{http_code}' --data '{"code":"AAAAA-BBBBB-CCCCC-DDDDD"}' http://pond.local/code)"
[[ "$status" == 403 ]] || die "A wrong recovery code got $status, not 403"
status="$(curl --silent --output /dev/null --write-out '%{http_code}' --data "{\"code\":\"$setup_code\"}" http://pond.local/code)"
[[ "$status" == 403 ]] || die "The first setup code got $status on the recovery page, not 403"
echo "the recovery page is up, and takes no setup code and no wrong recovery code"
said "listens"
reachable "80" ""
tell_pond recovered
await "recovery page closed" 300
said "recovery page closed"
reachable "" ""
# The screen of a Pond that is set up, as its owner sees it, kept as a picture. The screen draws itself again every ten seconds.
sleep 15
rm -f check-screen.ppm
echo "screendump check-screen.ppm" | nc --send-only --unixsock /tmp/monitor
sleep 2
words="$(tesseract check-screen.ppm stdout 2>/dev/null | tr --delete '[:space:]')"
[[ "$words" == *Backups* ]] || die "The screen's status doesn't show the backups: tesseract read ${words:-nothing}, see out/check-screen.ppm"
echo "out/check-screen.ppm has the screen of a Pond that is set up, with its backups"
if getent hosts pond.local >/dev/null; then die "pond.local still resolves after the recovery page closed"; fi
echo "the recovery page closed, and nothing answers again"

# Off until the owner asks, as Mayfly does by leaving a request for the Pond's root helper. Then it opens a root shell to the owner's
# key and to no other, with no password, on port 22 and no other port. A VM has no tailnet, so the shell listens on the home network
# here, in a drop-in only root can make: that the tailnet's own addresses are the ones it listens on is not something this can show.
step "The owner's shell: off until asked, then for the owner's key alone, then off again"
said_from_here
ssh-keygen -q -t ed25519 -N '' -C owner -f /tmp/owner-key
ssh-keygen -q -t ed25519 -N '' -C stranger -f /tmp/stranger-key
ssh_to() {
  local key="$1" address="$2"
  shift 2
  ssh -i "$key" -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR -o ConnectTimeout=10 "${SSH_USER:-root}@$address" "$@"
}
await "shell refuses what isn't a key, and a request that is a link" 300
said "shell refuses"
reachable "" ""
tell_pond "shell $(cat /tmp/owner-key.pub)"
await "shell on, and status tells mayfly so" 300
said "shell on"
# What a connection to port 22 meets, said plainly: a banner, a refusal, or silence, which a firewall that drops makes.
probe="$(timeout 10 ncat --wait 5 "$ipv4" 22 </dev/null 2>&1 | head --bytes 80 | tr '\r\n' '  ')" || true
echo "port 22 at $ipv4 answers: ${probe:-nothing}"
reachable "22" ""
[[ "$(ssh_to /tmp/owner-key "$ipv4" 'id --user; getenforce')" == $'0\nEnforcing' ]] || die "The owner's key didn't open a root shell on an enforcing Pond"
echo "the owner's key opens a root shell, with SELinux enforcing"
# The same key signs in as mayfly, which runs the apps: it sees them with Podman, and nothing that is root's.
# shellcheck disable=SC2016  # Podman's template is for the Pond's shell to pass on.
mine="$(SSH_USER=mayfly ssh_to /tmp/owner-key "$ipv4" 'id --user --name; test "$(id --user)" != 0 && echo unprivileged
  podman ps --filter name=pond-check-pause --format "{{.State}}"
  cat /var/lib/pond/setup-code 2>/dev/null || echo unread
  sudo --non-interactive true 2>/dev/null || echo no-sudo' || true)"
[[ "$mine" == $'mayfly\nunprivileged\nrunning\nunread\nno-sudo' ]] || die "Signing in as mayfly gave: ${mine:-nothing}"
echo "and signs in as mayfly, which sees its apps with Podman and nothing of root's"
if ssh_to /tmp/stranger-key "$ipv4" true 2>/dev/null; then die "A key the owner didn't give opened the shell"; fi
if SSH_USER=mayfly ssh_to /tmp/stranger-key "$ipv4" true 2>/dev/null; then die "A key the owner didn't give signed in as mayfly"; fi
password="$(ssh -o PreferredAuthentications=password -o PubkeyAuthentication=no -o BatchMode=yes -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o ConnectTimeout=10 "root@$ipv4" true 2>&1 || true)"
[[ "$password" == *"Permission denied (publickey)"* ]] || die "The shell offers more than keys: $password"
echo "a key the owner didn't give is refused, and the shell takes nothing but keys"
tell_pond shelled
await "shell off" 300
said "shell off"
reachable "" ""
if ssh_to /tmp/owner-key "$ipv4" true 2>/dev/null; then die "The shell answers after the owner turned it off"; fi
echo "the owner turned it off, and nothing answers"

step "After a reboot, the pod is back, setup stays done, and the health check still passes"
said_from_here
tell_pond checked
await "pod back after the reboot" 420
await "ready after the reboot"
said "health check"
echo "the pod is back, started by Podman with mayfly's session"
said "timezone after the reboot"
said "setup page"
said "mdns"
said "listens"
reachable "" ""
power_off

# The 4 GB of the smallest Pond the design names: a model takes more than the apps do.
step "With 4 GB, a model from Hugging Face runs on the Pond, as its owner asks from a device"
boot 4096
await "model runs on the Pond" 1800
said "model"
said "listens"
reachable "" ""
power_off

printf '\nThe Pond does what the design says.\n'
