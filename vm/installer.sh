#!/usr/bin/env bash
# Makes out/pond-installer.img.xz, the USB stick that installs a Pond onto a computer's own disk, from out/stick.qcow2, once
# it has done so in a VM made like a small PC: UEFI firmware, an empty NVMe disk inside, a USB drive of someone's backups left
# plugged in, and no network. It types at the VM's keyboard as the screen asks: only the disk inside is offered, a word other
# than the one asked for erases nothing, and the one asked for installs the Pond. Then the stick comes out, and the installed
# Pond boots on a home network of its own, where it is set up as any Pond is, from the QR code on its screen.
# Run it after vm/disk.sh --installer.
set -euo pipefail
# shellcheck source=lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
inside || enter "$@"

cd /out
[[ -e stick.qcow2 ]] || die "No out/stick.qcow2: run vm/disk.sh --installer first"
readonly FIRMWARE=/usr/share/edk2/ovmf
[[ -e "$FIRMWARE/OVMF_CODE.fd" && -e "$FIRMWARE/OVMF_VARS.fd" ]] || die "No UEFI firmware in $FIRMWARE: $(ls /usr/share/edk2 "$FIRMWARE" 2>&1)"
# GitHub takes no file of a release larger than this.
readonly LARGEST=$((2 * 1024 * 1024 * 1024))
qemu=""
trap '[[ -z "$qemu" ]] || kill "$qemu" 2>/dev/null || true' EXIT

# The PC: its firmware, which keeps what an install tells it, and its disk. Further devices as given.
pc() {
  rm -f /tmp/monitor
  qemu-system-x86_64 -machine q35,accel=kvm -cpu host -smp 2 -m 4096 -display none -vga std \
    -drive if=pflash,format=raw,unit=0,readonly=on,file="$FIRMWARE/OVMF_CODE.fd" -drive if=pflash,format=raw,unit=1,file=uefi-vars.fd \
    -monitor unix:/tmp/monitor,server=on,wait=off \
    -drive if=none,id=inside,file=inside.qcow2,cache=unsafe -device nvme,drive=inside,serial=POND-INSIDE \
    "$@" &
  qemu=$!
  await_monitor
}

# Fails with what the screen shows, which is where the installer speaks.
failed() {
  local words
  words="$(look installer-failed.ppm 2>/dev/null)" || true
  grep --text POND-INSTALLER installer.log | tail --lines 20 || true
  die "$1: the screen reads ${words:-nothing}, see out/installer-failed.ppm and out/installer.log"
}

# Waits for the installer to have said a line so many times.
said() {
  local line="POND-INSTALLER $1" times="$2" waited
  for waited in $(seq "$3"); do
    (( waited % 30 == 0 )) && echo "  waiting for the installer to say \"$1\" (${waited}s)"
    (( $(grep --count --text --fixed-strings "$line" installer.log || true) >= times )) && return
    if grep --quiet --text --fixed-strings "POND-INSTALLER failed" installer.log; then failed "The install failed"; fi
    kill -0 "$qemu" 2>/dev/null || die "QEMU stopped: see out/installer.log"
    sleep 1
  done
  failed "The installer never said \"$1\""
}

# Presses keys on the PC's keyboard, one at a time.
press() {
  local key
  for key in "$@"; do
    monitor "sendkey $key"
    sleep 0.3
  done
}

# The screen, once it has words that are asked for.
screen_says() {
  local picture="$1" words="" wanted="$2"
  for _ in $(seq 20); do
    words="$(look "$picture")" || true
    [[ "$words" == *"$wanted"* ]] && return
    sleep 2
  done
  die "The screen never said $wanted: tesseract read ${words:-nothing}, see out/$picture"
}

# Whether a disk has had nothing written to it.
untouched() { [[ "$(qemu-img map --force-share --output=json "$1" | jq 'any(.[]; .data)')" == false ]]; }

echo "Making out/pond-installer.img from the stick's disk"
rm -f pond-installer.img pond-installer.img.xz installer.log installed.log installer-*.ppm inside.qcow2 backups.qcow2 uefi-vars.fd
qemu-img convert -O raw stick.qcow2 pond-installer.img
cp "$FIRMWARE/OVMF_VARS.fd" uefi-vars.fd
qemu-img create -q -f qcow2 inside.qcow2 64G
qemu-img create -q -f qcow2 backups.qcow2 64G
touch installer.log

echo "Starting the PC from the stick, with no network"
# The stick's writes are kept aside, so what is released is the stick as it was made. A restart ends the VM.
pc -no-reboot -nic none -serial file:installer.log -device qemu-xhci,id=usb \
  -drive if=none,id=stick,file=pond-installer.img,format=raw,snapshot=on -device usb-storage,bus=usb.0,drive=stick,removable=on,bootindex=1 \
  -drive if=none,id=backups,file=backups.qcow2 -device usb-storage,bus=usb.0,drive=backups
follow installer.log 'POND-INSTALLER|Kernel panic' "$qemu"
said "offers" 1 600
offer="$(grep --text --max-count 1 "POND-INSTALLER offers" installer.log | tr --delete '\r' | sed 's/.*POND-INSTALLER offers //')"
[[ "$offer" == /dev/nvme0n1 ]] || failed "The installer offers \"$offer\", not the disk inside alone"
screen_says installer-disks.ppm insidethiscomputer
echo "the screen offers the disk inside, and neither the stick nor the USB drive"

press 1 ret
said "asks to confirm /dev/nvme0n1" 1 30
screen_says installer-confirm.ppm EVERYTHING
press y e s ret
said "not confirmed" 1 30
said "offers" 2 30
untouched inside.qcow2 || die "The disk was written to before the word was typed"
echo "a word other than the one asked for erases nothing"

press 1 ret
said "asks to confirm /dev/nvme0n1" 2 30
press d e l e t e ret
said "installing onto /dev/nvme0n1" 1 30
said "installed" 1 1500
screen_says installer-done.ppm Pondisinstalled
echo "the Pond is installed"
press ret
for _ in $(seq 120); do
  kill -0 "$qemu" 2>/dev/null || break
  sleep 1
done
if kill -0 "$qemu" 2>/dev/null; then failed "The PC didn't restart"; fi
qemu=""
untouched backups.qcow2 || die "The USB drive of backups was written to"
echo "the USB drive was left as it was"

echo "The stick comes out, and the PC starts from its own disk, on the home network"
home_network
phone
pc -serial file:installed.log -netdev tap,id=lan,ifname=pond,script=no,downscript=no -device e1000e,netdev=lan
follow installed.log 'Linux version|Kernel panic' "$qemu"
setup_from_the_screen installer-installed.ppm "$qemu" installed.log
echo "the installed Pond starts from the PC's disk and is set up as any Pond is"
kill "$qemu"
qemu=""

echo "Compressing the stick's image, which takes a few minutes"
rm -f inside.qcow2 backups.qcow2 uefi-vars.fd
xz --threads=0 -3 pond-installer.img
size="$(stat --format %s pond-installer.img.xz)"
(( size < LARGEST )) || die "out/pond-installer.img.xz is $size bytes, more than a release takes"
echo "out/pond-installer.img.xz is $(du --human-readable pond-installer.img.xz | cut --fields 1)"
