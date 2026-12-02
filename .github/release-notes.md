**In VirtualBox or VMware:** download `pond.ova`, import it, set its network adapter to **Bridged**, and start it. Its screen shows the address to open from a phone on the same network.

**On a PC of its own** (new, and tried only in a virtual machine so far): write `pond-installer.img.xz` to a USB stick of 16 GB or more with Raspberry Pi Imager or balenaEtcher, start the PC from it with a screen and keyboard attached, in UEFI mode, and follow the screen. It lists the disks inside the PC and **erases the one you choose**, once you type `delete`.

Every Pond updates to this release, as `ghcr.io/mayfly-labs/pond:stable` now names `${DIGEST}`, signed with the key each Pond carries.

To check what you downloaded:

```sh
sha256sum --check pond.ova.sha256   # or pond-installer.img.xz.sha256
gh attestation verify pond.ova --repo mayfly-labs/pond   # or pond-installer.img.xz
cosign verify --new-bundle-format=false --insecure-ignore-tlog \
  --key https://raw.githubusercontent.com/mayfly-labs/pond/${GITHUB_REF_NAME}/os/rootfs/etc/pki/containers/pond.pub \
  ghcr.io/mayfly-labs/pond:${VERSION}
```
