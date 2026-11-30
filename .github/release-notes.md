**In VirtualBox or VMware:** download `pond.ova`, import it, set its network adapter to **Bridged**, and start it. Its screen shows the address to open from a phone on the same network.

Every Pond updates to this release, as `ghcr.io/mayfly-labs/pond:stable` now names `${DIGEST}`, signed with the key each Pond carries.

To check what you downloaded:

```sh
sha256sum --check pond.ova.sha256
gh attestation verify pond.ova --repo mayfly-labs/mayfly-pond
cosign verify --new-bundle-format=false --insecure-ignore-tlog \
  --key https://raw.githubusercontent.com/mayfly-labs/mayfly-pond/${GITHUB_REF_NAME}/os/rootfs/etc/pki/containers/pond.pub \
  ghcr.io/mayfly-labs/pond:${VERSION}
```
