#!/usr/bin/env bash
# Boots out/pond.qcow2 and opens a root shell on its console, to look around. A Pond has no way in, so the VM's
# firmware hands it systemd credentials: a unit that runs the shell, shell.service, in place of the console's login,
# and a welcome with Mayfly's logo, welcome.ans. The image doesn't change, and only a VM's firmware can do this.
# The setup page is at http://localhost:8080 meanwhile.
# What you do is kept in out/shell.qcow2, not in the disk: --fresh starts from the disk again.
# Leave with `poweroff`, or pull the plug with Ctrl-A then X. Run it after vm/disk.sh: vm/shell.sh [--fresh]
set -euo pipefail
# shellcheck source=lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
ENTER_WITH=(--interactive --tty --publish 127.0.0.1:8080:8080)
inside || enter "$@"

cd /out
[[ -e pond.qcow2 ]] || die "No out/pond.qcow2: run vm/disk.sh first"
[[ "${1:-}" != --fresh ]] || rm -f shell.qcow2
[[ -e shell.qcow2 ]] || qemu-img create -q -f qcow2 -b pond.qcow2 -F qcow2 shell.qcow2

echo "Booting the Pond: a root shell opens on its console in a moment"
exec qemu-system-x86_64 -machine q35,accel=kvm -cpu host -smp 2 -m 2048 -nographic \
  -drive if=virtio,file=shell.qcow2 \
  -nic user,model=virtio-net-pci,hostfwd=tcp::8080-:80 \
  -smbios "type=11,value=io.systemd.credential.binary:systemd.extra-unit.pond-shell.service=$(base64 --wrap=0 /vm/shell.service)" \
  -smbios "type=11,value=io.systemd.credential.binary:systemd.unit-dropin.multi-user.target~pond-shell=$(printf '[Unit]\nWants=pond-shell.service\n' | base64 --wrap=0)" \
  -smbios type=11,value=io.systemd.credential:systemd.extra-unit.serial-getty@ttyS0.service= \
  -smbios "type=11,value=io.systemd.credential.binary:welcome=$(base64 --wrap=0 /vm/welcome.ans)"
