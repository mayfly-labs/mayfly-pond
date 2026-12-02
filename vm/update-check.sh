#!/usr/bin/env bash
# Boots out/pond.qcow2 and has it update as a Pond does, which nothing else here has done: it switches to a good update and stays,
# then to an update that fails its health check, which greenboot rolls back after its tries, and the Pond has written down the
# image that failed and won't switch to it again. The updates are two images built here from the Pond under test, put in the VM
# on disks of their own. Run it after vm/disk.sh, with the image built: vm/update-check.sh [image]
set -euo pipefail
# shellcheck source=lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

# As given, for the run inside the container.
readonly ARGS=("$@")
readonly IMAGE="${1:-localhost/pond}"

if ! inside; then
  mkdir -p "$OUT"
  for kind in good bad; do
    podman build --quiet --build-arg "BASE=$IMAGE" --build-arg "KIND=$kind" --file "$VM/updates.Containerfile" --tag "localhost/pond-$kind" "$VM" >/dev/null
  done
  # One archive of each, in the format the installer's disk uses, which the Pond's Podman reads from a disk as it is.
  for kind in good bad; do
    rm -f "$OUT/pond-$kind.tar"
    podman save --quiet --format oci-archive --output "$OUT/pond-$kind.tar" "localhost/pond-$kind"
  done
  enter "${ARGS[@]}"
fi

cd /out
[[ -e pond.qcow2 ]] || die "No out/pond.qcow2: run vm/disk.sh first"
qemu=""
trap '[[ -z "$qemu" ]] || kill "$qemu" 2>/dev/null || true' EXIT

step() { printf '\n== %s\n' "$1"; }

# Waits for a line the check inside the Pond writes to its console, which it writes on every boot of the three it takes.
await() {
  local line="POND-UPDATE $1" waited
  for waited in $(seq "${2:-600}"); do
    (( waited % 30 == 0 )) && echo "  waiting for the Pond to say \"$1\" (${waited}s)"
    if grep --quiet --text "POND-UPDATE FAILED" update.log; then
      grep --text --before-context 30 "POND-UPDATE FAILED" update.log
      die "The check inside the Pond failed"
    fi
    grep --quiet --text --fixed-strings "$line" update.log && return
    kill -0 "$qemu" 2>/dev/null || die "QEMU stopped: see out/update.log"
    sleep 1
  done
  tail --lines 40 update.log
  die "The Pond didn't say \"$1\" in time: see out/update.log"
}

# What the Pond said, for the lines that begin this way.
said() { grep --text --only-matching "POND-UPDATE $1.*" update.log | sed 's/^POND-UPDATE //; s/\r$//' | sort --unique || true; }

rm -f update.qcow2 update.log
qemu-img create -q -f qcow2 -b pond.qcow2 -F qcow2 update.qcow2
touch update.log

step "The Pond boots as built, and takes in two updates from a disk"
# The VM reboots itself, and keeps the credentials, which the firmware hands it again each boot.
qemu-system-x86_64 -machine q35,accel=kvm -cpu host -smp 2 -m 2048 -display none -nic none \
  -chardev file,id=console,path=update.log,append=on -serial chardev:console \
  -drive if=none,id=pond,file=update.qcow2,cache=unsafe -device virtio-blk-pci,drive=pond,bootindex=1 \
  -drive if=none,id=good,file=pond-good.tar,format=raw,readonly=on -device virtio-blk-pci,drive=good,serial=good \
  -drive if=none,id=bad,file=pond-bad.tar,format=raw,readonly=on -device virtio-blk-pci,drive=bad,serial=bad \
  -smbios "type=11,value=io.systemd.credential.binary:systemd.extra-unit.pond-update-check.service=$(base64 --wrap=0 /vm/pond-update-check.service)" \
  -smbios "type=11,value=io.systemd.credential.binary:systemd.unit-dropin.multi-user.target~pond-update-check=$(printf '[Unit]\nWants=pond-update-check.service\n' | base64 --wrap=0)" \
  -smbios "type=11,value=io.systemd.credential.binary:pond-update-check=$(base64 --wrap=0 /vm/pond-update-check.sh)" &
qemu=$!
follow update.log 'POND-UPDATE|Reached target .*(Multi-User|[Pp]ower)|reboot: |greenboot' "$qemu"
await "images loaded" 900
said "original image"

step "A good update is switched to, and stays"
await "good update stayed" 900

step "An update that fails its health check is switched to, and the Pond goes back"
await "rolled back from the bad update" 2400
said "bad boot"
said "rolled back"

step "The Pond has written down the image that failed, and doesn't switch to it again"
await "failed image not tried again" 600
said "remembered"

kill "$qemu" 2>/dev/null || true
qemu=""
printf '\nA Pond updates, rolls a failing update back, and doesn'"'"'t try it again.\n'
