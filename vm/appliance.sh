#!/usr/bin/env bash
# Makes out/pond.ova from out/appliance.qcow2, for VirtualBox and VMware to import, then boots its disk on the hardware
# VirtualBox gives a guest: a PIIX chipset, BIOS, a SATA disk and an Intel network card, on a home network of its own.
# It boots with the network cable out, and passes once the screen says it waits for the home network, then with the cable in,
# pond.local answers with the setup page and the screen draws itself again with a QR code that opens it with a code that works.
# It keeps both screens, in out/appliance-waiting.ppm and out/appliance-screen.ppm. Run it after vm/disk.sh --appliance.
set -euo pipefail
# shellcheck source=lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
inside || enter "$@"

cd /out
[[ -e appliance.qcow2 ]] || die "No out/appliance.qcow2: run vm/disk.sh --appliance first"
qemu=""
trap '[[ -z "$qemu" ]] || kill "$qemu" 2>/dev/null || true' EXIT

# What the appliance asks of the machine it's imported on. VirtualBox and VMware read the same OVF 1.0.
ovf() {
  local size="$1" capacity="$2"
  cat <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<Envelope ovf:version="1.0" xml:lang="en-US" xmlns="http://schemas.dmtf.org/ovf/envelope/1" xmlns:ovf="http://schemas.dmtf.org/ovf/envelope/1" xmlns:rasd="http://schemas.dmtf.org/wbem/wscim/1/cim-schema/2/CIM_ResourceAllocationSettingData" xmlns:vssd="http://schemas.dmtf.org/wbem/wscim/1/cim-schema/2/CIM_VirtualSystemSettingData">
  <References>
    <File ovf:id="file1" ovf:href="pond-disk1.vmdk" ovf:size="$size"/>
  </References>
  <DiskSection>
    <Info>The Pond's disk</Info>
    <Disk ovf:diskId="vmdisk1" ovf:fileRef="file1" ovf:capacity="$capacity" ovf:format="http://www.vmware.com/interfaces/specifications/vmdk.html#streamOptimized"/>
  </DiskSection>
  <NetworkSection>
    <Info>The home network</Info>
    <Network ovf:name="Bridged">
      <Description>Bridge it to the home network, so phones there find pond.local</Description>
    </Network>
  </NetworkSection>
  <VirtualSystem ovf:id="Pond">
    <Info>A Pond: Mayfly, headless, for the owner's devices over Tailscale</Info>
    <Name>Pond</Name>
    <OperatingSystemSection ovf:id="101">
      <Info>Fedora bootc</Info>
      <Description>Other Linux (64-bit)</Description>
    </OperatingSystemSection>
    <VirtualHardwareSection>
      <Info>2 CPUs, 4 GB, a SATA disk and an Intel network card</Info>
      <System>
        <vssd:ElementName>Virtual Hardware Family</vssd:ElementName>
        <vssd:InstanceID>0</vssd:InstanceID>
        <vssd:VirtualSystemIdentifier>Pond</vssd:VirtualSystemIdentifier>
        <vssd:VirtualSystemType>vmx-14</vssd:VirtualSystemType>
      </System>
      <Item>
        <rasd:ElementName>2 virtual CPUs</rasd:ElementName>
        <rasd:InstanceID>1</rasd:InstanceID>
        <rasd:ResourceType>3</rasd:ResourceType>
        <rasd:VirtualQuantity>2</rasd:VirtualQuantity>
      </Item>
      <Item>
        <rasd:AllocationUnits>byte * 2^20</rasd:AllocationUnits>
        <rasd:ElementName>4096 MB of memory</rasd:ElementName>
        <rasd:InstanceID>2</rasd:InstanceID>
        <rasd:ResourceType>4</rasd:ResourceType>
        <rasd:VirtualQuantity>4096</rasd:VirtualQuantity>
      </Item>
      <Item>
        <rasd:ElementName>SATA controller</rasd:ElementName>
        <rasd:InstanceID>3</rasd:InstanceID>
        <rasd:ResourceSubType>AHCI</rasd:ResourceSubType>
        <rasd:ResourceType>20</rasd:ResourceType>
      </Item>
      <Item>
        <rasd:AddressOnParent>0</rasd:AddressOnParent>
        <rasd:ElementName>Disk</rasd:ElementName>
        <rasd:HostResource>ovf:/disk/vmdisk1</rasd:HostResource>
        <rasd:InstanceID>4</rasd:InstanceID>
        <rasd:Parent>3</rasd:Parent>
        <rasd:ResourceType>17</rasd:ResourceType>
      </Item>
      <Item>
        <rasd:AutomaticAllocation>true</rasd:AutomaticAllocation>
        <rasd:Connection>Bridged</rasd:Connection>
        <rasd:ElementName>Network card</rasd:ElementName>
        <rasd:InstanceID>5</rasd:InstanceID>
        <rasd:ResourceSubType>E1000</rasd:ResourceSubType>
        <rasd:ResourceType>10</rasd:ResourceType>
      </Item>
    </VirtualHardwareSection>
  </VirtualSystem>
</Envelope>
EOF
}

echo "Making out/pond.ova"
rm -rf ova pond.ova
mkdir ova
qemu-img convert -O vmdk -o subformat=streamOptimized appliance.qcow2 ova/pond-disk1.vmdk
ovf "$(stat --format %s ova/pond-disk1.vmdk)" "$(qemu-img info --output json appliance.qcow2 | jq '.["virtual-size"]')" >ova/pond.ovf
(cd ova && sha256sum pond.ovf pond-disk1.vmdk | awk '{ printf "SHA256(%s)= %s\n", $2, $1 }' >pond.mf)
# The descriptor first, as OVF asks.
tar --create --format=ustar --file pond.ova --directory ova pond.ovf pond.mf pond-disk1.vmdk
echo "out/pond.ova is $(du --human-readable pond.ova | cut --fields 1)"

# Says something to QEMU's monitor.
monitor() { printf '%s\n' "$@" | nc --send-only --unixsock /tmp/monitor; }

# What the screen shows now, kept as a picture, and its words as tesseract reads them, run together: it reads words well, and
# may read a space into one, or misread a digit.
look() {
  rm -f "$1"
  monitor "screendump $1"
  sleep 2
  [[ -s "$1" ]] || die "QEMU didn't save the screen"
  tesseract "$1" stdout 2>/dev/null | tr --delete '[:space:]'
}

home_network
phone
rm -f /tmp/monitor appliance.log appliance-waiting.ppm appliance-screen.ppm
echo "Booting its disk as VirtualBox would, with its network cable out"
# The disk as imported, its writes kept aside, so the appliance stays as it was made. Paused at first, to take the cable out.
qemu-system-x86_64 -S -machine pc,accel=kvm -cpu host -smp 2 -m 4096 -display none -vga std \
  -serial file:appliance.log -monitor unix:/tmp/monitor,server=on,wait=off \
  -device ahci,id=sata -drive if=none,id=disk,file=ova/pond-disk1.vmdk,format=vmdk,snapshot=on -device ide-hd,drive=disk,bus=sata.0 \
  -netdev tap,id=lan,ifname=pond,script=no,downscript=no -device e1000,netdev=lan,id=nic &
qemu=$!
for _ in $(seq 50); do
  [[ -S /tmp/monitor ]] && break
  sleep 0.2
done
monitor "set_link nic off" "cont"
# Its console is its screen, so the serial port has only the kernel's word: what it's waiting for goes in CI's log instead.
follow appliance.log 'Linux version|Kernel panic|[Ee]rror' "$qemu"

# With no network, the screen says it waits for the home network, and shows no code that would lead nowhere.
waiting=false
started=$SECONDS
for waited in $(seq 60); do
  (( waited % 6 == 0 )) && echo "  waiting for the screen to say it waits for the home network ($((SECONDS - started))s)"
  words="$(look appliance-waiting.ppm)" || true
  # By the line under the headline, which shows with the cable out alone: tesseract reads its plain letters well, and the bold
  # ones above less so, "network" as "netuork".
  if [[ "$words" == *Checkthenetworkcable* ]]; then
    waiting=true
    break
  fi
  kill -0 "$qemu" 2>/dev/null || die "QEMU stopped: see out/appliance.log"
  sleep 5
done
$waiting || die "With its cable out, the screen never said it waits for the home network: tesseract read ${words:-nothing}, see out/appliance-waiting.ppm"
zbarimg --quiet --raw appliance-waiting.ppm >/dev/null 2>&1 && die "With its cable out, the screen shows a QR code: see out/appliance-waiting.ppm"
echo "with its cable out, the screen says it waits for the home network, and shows no code"
monitor "set_link nic on"
echo "Its cable in"

answered=false
for waited in $(seq 200); do
  (( waited % 10 == 0 )) && echo "  waiting for pond.local to answer ($((waited * 3))s)"
  if curl --silent --max-time 3 http://pond.local/ | grep --quiet '<title>Set up your Pond</title>'; then
    answered=true
    break
  fi
  kill -0 "$qemu" 2>/dev/null || die "QEMU stopped: see out/appliance.log"
  sleep 3
done
$answered || die "pond.local didn't answer with the setup page: see out/appliance.log"
echo "pond.local answers with the setup page, on the hardware VirtualBox gives"
# The screen draws itself again, as the console's agetty is told to: the QR code, and the setup page at the box's address on
# the home network too, which vm/check.sh finds is the right one.
seen=""
for _ in $(seq 20); do
  words="$(look appliance-screen.ppm)"
  seen="$(zbarimg --quiet --raw appliance-screen.ppm 2>/dev/null)" && break
  sleep 3
done
echo "out/appliance-screen.ppm has what the screen shows"
# What a phone's camera reads off the screen: the setup page's address, with a code the page takes.
[[ -n "$seen" ]] || die "Once its cable was in, the screen never showed a QR code: see out/appliance-screen.ppm"
[[ "$words" == *pond.localdoesn* ]] || die "The screen doesn't show the setup page at its address on the home network: tesseract read $words"
echo "the screen drew itself again once the cable was in, with the QR code and the box's address on the home network"
[[ "$seen" =~ ^http://pond\.local/#([0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){3})$ ]] || die "The screen's QR code says $seen, not where to set the Pond up"
curl --fail --silent --show-error --data "{\"code\":\"${BASH_REMATCH[1]}\"}" http://pond.local/code | jq --exit-status .token >/dev/null \
  || die "The setup page didn't take the code from the screen's QR code"
echo "the QR code on the screen opens the setup page with a code it takes"
rm -rf ova
