# Security

## Reporting a problem

Please report a vulnerability in the Pond, or in the way it is built, signed or updated, privately: use
[GitHub's private vulnerability reporting](https://github.com/mayfly-labs/mayfly-pond/security/advisories/new) on this
repository, not a public issue. It's one person's project, so expect a reply within a few days, not hours.

A flaw in Mayfly itself belongs in [its repository](https://github.com/JGalego/mayfly).

## What counts

The [design](docs/design.md#security) says what a Pond promises and what it accepts. These are in scope:

- a way into a Pond other than its setup page and the owner's paired devices, or something that listens on the home network
  when the design says nothing does;
- a way to make a Pond take an image the owner's key didn't sign, or to keep it from taking one that is;
- a way to finish setup in the owner's place, or to read the setup code, a pairing link or a recovery code;
- a build or CI weakness that lets someone else publish an image under `ghcr.io/mayfly-labs/pond`.

Known and accepted, so not a report: the SSD isn't encrypted, and the setup page is plain HTTP on the home network for the few
minutes of setup.

## Releases

Every release's image is signed with the key in [`pond.pub`](os/rootfs/etc/pki/containers/pond.pub), which each Pond carries.
Its release notes say how to check what you downloaded.
