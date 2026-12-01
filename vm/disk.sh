#!/usr/bin/env bash
# Makes out/pond.qcow2, a disk the Pond boots from, without root: a throwaway Fedora CoreOS VM is handed the image on
# one disk and runs `bootc install` onto another. Run it once the image is built: vm/disk.sh [--appliance] [image].
# With --appliance it makes out/appliance.qcow2, for VirtualBox and VMware, whose console is the screen.
set -euo pipefail
# shellcheck source=lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

# As given, for the run inside the container.
readonly ARGS=("$@")
appliance=false
if [[ "${1:-}" == --appliance ]]; then
  appliance=true
  shift
fi
readonly IMAGE="${1:-localhost/pond}"
# Systemd writes to the last console, where the setup code shows: the screen of a VM someone looks at, or the serial port
# CI reads its checks from. The kernel writes to both.
if $appliance; then
  # The appliance's disk is the owner's too: it holds their apps' data, and the VMDK stores only what's been written, so a roomy
  # disk costs nothing to download or to import. The CI's own is small, to be quick.
  readonly DISK=appliance.qcow2 DISK_SIZE=64G CONSOLES="--karg console=ttyS0 --karg console=tty0"
else
  readonly DISK=pond.qcow2 DISK_SIZE=16G CONSOLES="--karg console=ttyS0"
fi
# Where a Pond will look for its updates, which the install writes into the disk, with the image's policy to check them by.
readonly UPDATES="ghcr.io/mayfly-labs/pond:stable"
readonly STREAM="https://builds.coreos.fedoraproject.org/streams/stable.json"

if ! inside; then
  mkdir -p "$OUT"
  rm -f "$OUT/pond.oci.tar"
  podman save --quiet --format oci-archive --output "$OUT/pond.oci.tar" "$IMAGE"
  enter "${ARGS[@]}"
fi

cd /out

# Fedora CoreOS for QEMU, checked against the hash its stream publishes, and kept for the next run.
coreos() {
  local artifact url file
  artifact="$(curl --fail --silent --show-error "$STREAM" | jq '.architectures.x86_64.artifacts.qemu.formats["qcow2.xz"].disk')"
  url="$(jq --raw-output .location <<<"$artifact")"
  file="cache/$(basename "$url" .xz)"
  if [[ ! -e "$file" ]]; then
    mkdir -p cache
    curl --fail --location --silent --show-error "$url" | xz --decompress >"$file.part"
    echo "$(jq --raw-output '.["uncompressed-sha256"]' <<<"$artifact")  $file.part" | sha256sum --check --quiet
    mv "$file.part" "$file"
  fi
  echo "$file"
}

# What the VM does once it's up: load the image, install it onto the empty disk, say so, and power off either way.
installer() {
  cat <<EOF
[Unit]
Description=Install the Pond onto the empty disk

[Service]
Type=oneshot
StandardOutput=journal+console
StandardError=journal+console
ExecStart=/usr/bin/podman load --quiet --input /dev/disk/by-id/virtio-image
ExecStart=/usr/bin/podman run --rm --privileged --pid=host --security-opt label=type:unconfined_t --volume /dev:/dev --volume /var/lib/containers:/var/lib/containers $IMAGE bootc install to-disk --generic-image --wipe $CONSOLES --enforce-container-sigpolicy --target-imgref $UPDATES /dev/disk/by-id/virtio-pond
ExecStart=/usr/bin/echo POND-INSTALLED
ExecStopPost=/usr/bin/systemctl --no-block poweroff

[Install]
WantedBy=multi-user.target
EOF
}

echo "Fetching Fedora CoreOS"
base="$(coreos)"
qemu-img create -q -f qcow2 -b "$base" -F qcow2 installer.qcow2 30G
rm -f "$DISK"
qemu-img create -q -f qcow2 "$DISK" "$DISK_SIZE"
jq --null-input --arg unit "$(installer)" \
  '{ignition: {version: "3.4.0"}, systemd: {units: [{name: "pond-install.service", enabled: true, contents: $unit}]}}' >installer.ign

echo "Installing the Pond onto out/$DISK, which takes a few minutes: out/install.log has the VM's console"
# Nothing here is worth keeping if the host stops halfway, so the disks skip the host's syncs, which makes this far quicker.
timeout 30m qemu-system-x86_64 -machine q35,accel=kvm -cpu host -smp 4 -m 2048 -display none -no-reboot -nic none \
  -serial file:install.log -fw_cfg name=opt/com.coreos/config,file=installer.ign \
  -drive if=none,id=installer,file=installer.qcow2,cache=unsafe -device virtio-blk-pci,drive=installer,bootindex=1 \
  -drive if=none,id=image,file=pond.oci.tar,format=raw,readonly=on -device virtio-blk-pci,drive=image,serial=image \
  -drive if=none,id=pond,file="$DISK",cache=unsafe -device virtio-blk-pci,drive=pond,serial=pond &
installing=$!
# The VM coming up, then bootc's own steps, as they happen.
follow install.log 'Reached target .*Multi-User|Starting .*pond-install|Installing|Initializing|Deploying|bootloader|Finalizing|complete|POND-INSTALLED|[Ee]rror' "$installing"
wait "$installing" || true

if ! grep --quiet --text POND-INSTALLED install.log; then
  tail --lines 40 install.log
  die "The install failed: see out/install.log"
fi
rm installer.qcow2 installer.ign pond.oci.tar
echo "out/$DISK"
