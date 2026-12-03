# Design: Pond

Status, 2026-12-02: agreed on 2026-11-30. The image builds for both architectures, meets its policies in CI, and boots in a VM there, as a VirtualBox and VMware appliance that every release attaches. A USB installer puts it onto a PC's own disk, tried in a VM and on no physical PC yet. Mayfly's pond shell is in the image, and the owner has set a Pond up from a phone. CI's VM now updates a Pond: it switches to a good image and stays, switches to one that fails its health check and rolls back, and the Pond remembers the image that failed. A Pond signed out of Tailscale opens its page again for the recovery code, and takes its time zone from the owner's phone. A Pond has an owner's shell, off until they give a key, and a root helper that Mayfly asks for it, for updating now and for the power; and it pulls the images the next Mayfly pins before it switches to it. Mayfly's page for all of that, and its state version, are in the Mayfly this repo has pinned since 2026-12-02. It backs itself up each night to storage the owner picks. On 2026-12-03, CI's VM ran [a model on a Pond](#models-on-the-box) with 4 GB; no release carries that yet. Not built yet, in the order of the [plan](#plan): restoring a backup onto a new box, the Pi disk image, and anything that has booted on a Pi or on aarch64. Not proven: joining a tailnet again from the recovery page, which CI has no tailnet to do. A section marked *not built yet* is design only.

A Pond is a small box that stays on at home and runs Mayfly, so a maker's apps keep answering when their laptop closes. It runs the same Mayfly and the same app contract as a laptop, so an app moves between a laptop, a Pond and Enterprise unchanged. A Pi has no screen, and the appliance has the screen of its VM: the owner sets either up and uses it from their phone.

The first product is an image people put on hardware of their own: a used mini PC or thin client, from a [USB installer](#on-a-pc), or the same image as an appliance for VirtualBox or VMware, for people with a computer that's on anyway. A Raspberry Pi 5 with an NVMe SSD was the first aim, and waits since 2026-12-02: Pis cost far more than they did, and there is none here to try one on. Models are the owner's choice: a cloud key, an OpenAI-compatible endpoint elsewhere at home, or [a model on the box](#models-on-the-box).

## On the box

```mermaid
flowchart LR
  phone(["Owner's phone<br/>Tailscale app"]) -->|"https://pond.tail1a2b.ts.net"| serve
  setupPhone(["Phone on home Wi-Fi<br/>first boot and recovery"]) -->|"http://pond.local"| setup
  subgraph box["Pond"]
    serve["Tailscale Serve"] -->|"127.0.0.1"| page
    serve -->|"127.0.0.1"| pods
    setup["Setup page<br/>first boot and recovery"]
    subgraph user["user mayfly, rootless"]
      page["Mayfly<br/>owner page"] --> podman["Podman"]
      podman --> pods["App pods + Dex"]
    end
  end
  page -->|"HTTPS"| model(["Model provider<br/>owner's key"])
```

| Layer | Proposed | Verdict |
|---|---|---|
| OS | Fedora bootc | **Yes, on Fedora 45.** Fedora 44 and 45 both boot the Pi 5. 45 ships Podman 6, and Mayfly's integration tests pass on it. Fedora 44, with Podman 5.8, was the fallback |
| Pi boot | — | **Ours to build.** bootc neither installs nor updates the Pi's firmware, U-Boot and device trees. We build the Pi disk image ourselves, as Fedora IoT does, and keep that partition current |
| Rollback | Automatic, on failed health checks | **Yes, with greenboot, and a drop-in.** greenboot counts failed boots itself, in GRUB's environment, and after 3 runs `bootc rollback` and reboots, but only if its rollback trigger was written as the box shut down to finalize the update, which Fedora's unit never did: see the ledger. Proven in QEMU. Fedora's Pi chain is firmware → U-Boot → GRUB, to confirm on hardware |
| Containers | Rootless Podman under one user | **Yes.** `mayfly`, with lingering, so its pods run with nobody logged in |
| App pods | Quadlet units | **No.** Mayfly already owns its pods through `podman kube play`, and the units would be a second owner. Podman's own `podman-restart.service` brings the pods back at boot. See [Options considered](#options-considered) |
| Mayfly | Headless shell as a systemd service | **Yes.** Node 24 from Fedora's `nodejs24`, shipped inside the OS image |
| Network | Tailscale, loopback ports, firewall, SELinux enforcing | **Yes.** The base image brings Avahi and an SSH server, and no firewall: firewalld goes in, and the SSH server stays, off, for the owner's shell |
| Backups | restic to S3-compatible storage | **Yes** |
| Signing | Sigstore | **With a key pair, not keyless.** The box's container policy can't match the identity GitHub Actions signs with. `podman push` signs in the format the policy reads |

## Two repos

| mayfly repo | this repo |
|---|---|
| `src/shells/pond`: the headless shell, its stores and its page | The OS image: Containerfile, users, units, firewall, SELinux |
| The controller and phone server, shared by both shells | The setup service and its page, for first boot and recovery |
| An owner role and a recovery code for paired devices | Updates: channel, signature policy, health checks, rollback |
| Publishes the shell as a signed image this repo pins by digest | The Pi disk image, `pond-flash`, backups, CI, docs |

The shell ships inside the OS image, copied from Mayfly's published image at a pinned digest, the way the extension ships today. So a box has one version: the OS, Mayfly and the images Mayfly pins update and roll back together. The image proof fails unless the Pond's Podman is the one that Mayfly was tested on, as Mayfly's CI says at the commit its image was built from. When Fedora moves Podman, Mayfly's tests move first, then its pin here.

None of this changes the app contract. It does need these changes in the mayfly repo, each proposed there on its own:

1. **Podman 6.** Done: Mayfly's CI runs its integration tests on Podman 6.2.1, rootless on Fedora 45, and publishes only once they pass.
2. **Share the controller.** `controller.ts`, `phone-server.ts`, the phone page and the settings views move out of `src/shells/podman-desktop` to a place both shells use. The controller and the phone server import nothing from Podman Desktop today, so the extension shouldn't change.
3. **`src/shells/pond`.** Its composition root: keys and the mail account in files only `mayfly` can read, settings in a JSON file, phone access always on, apps started at boot through the existing autostart path.
4. **An owner role and a recovery code.** Today a paired phone can make apps but not change settings, by design. A Pond's owner has no other screen, so a paired device needs a role, owner or phone, and the owner needs a way back in when every owner device is gone. This touches the engine's pairing and its state.
5. **Restore onto a fresh box.** Done: Mayfly takes a saved state and each app's records onto a box with no apps, and deploys every app from them.
6. **A version on the state,** so an older Mayfly can tell a newer one wrote it. Done.
7. **Wording.** The Podman adapter tells people to fix things in Podman Desktop. The pond shell needs its own words.

The two repos meet in a few places, which the pond shell provides and this repo calls. Setup and the health check reach Mayfly on a socket in its runtime folder, which only `mayfly` and root can open: a pairing code lives in the running Mayfly's memory, so no separate command could make one.

- `GET /healthz` on the socket, for the health check.
- `POST /owner-pairing`, the owner's pairing link or what stands in the way, `GET /owner-paired`, whether a device of the owner's has paired, and `POST /recovery-works`, whether a code is the owner's recovery code, which it doesn't spend, for setup and for the page that opens again when the box is signed out.
- A command that writes the state and a whole copy of each app's records to a folder, and one that takes them back, for backups.
- A command that saves the state, for the update.
- A file listing the images this Mayfly pins, which the update reads from the new image before rebooting.

## First boot

The owner flashes the image to the SSD with `pond-flash` from this repo. It writes the image, makes a one-time code, writes the code to the SSD's boot partition, and prints it with a QR code. Sold hardware would carry the same code on a sticker. Before starting, the owner needs a Tailscale account and the Tailscale app on their phone.

```mermaid
sequenceDiagram
  actor O as Owner's phone
  participant S as Setup page (LAN)
  participant T as Tailscale
  participant M as Mayfly (tailnet)
  Note over S: Boots on Ethernet, announces pond.local
  O->>S: http://pond.local/#35;code (scans the QR)
  S->>S: Checks the code, and gives the phone a token
  S->>T: tailscale up
  T-->>S: Login URL
  S-->>O: Join your tailnet
  O->>T: Approves the box in their Tailscale account
  S-->>O: Joined the tailnet of you@example.com. Yours?
  O->>S: Yes
  S-->>O: Turn on HTTPS and turn off key expiry, if needed
  S->>M: Make an owner pairing code
  S-->>O: https://pond.tail1a2b.ts.net/#35;pair=secret
  O->>M: Pairs over the tailnet, keeps a device token
  Note over S: Closes port 80, stops mDNS
  M-->>O: Recovery code, shown once
  M-->>O: Add a model, then describe your first app
```

- **The code** sits in the URL's fragment, which browsers don't send, and the page posts it once. It is 80 bits, so no one finds it by trying: it always works, and five wrong tries in a row make the page refuse wrong ones for a minute. A device on the home network can flood it with wrong ones, and never keep the owner out. A new token ends the one before.
- **Joining Tailscale** uses Tailscale's login URL, so nothing secret goes from the phone to the box. The box names the account it joined, so the owner can tell it's theirs before pairing.
- **HTTPS:** Serve needs HTTPS certificates turned on in the tailnet, which a new Tailscale account doesn't have. Setup checks, says where to turn them on, and waits. That puts the box's name, `pond.<tailnet>.ts.net`, in public certificate logs, as on a laptop. The name `pond` says nothing about its owner.
- **Pairing** happens over the tailnet, as on a laptop today. The pairing secret crosses the LAN once, but it works only on the tailnet, only once, and for 5 minutes. The device token never crosses the LAN.
- **After setup** nothing listens on the LAN, unless the box falls off the tailnet. Resetting the Pond from the owner page, or reflashing it, starts first boot again.
- **The cost:** port 80 is plain HTTP. Someone already on the home network who can read its traffic during the few minutes of setup could finish setup in the owner's place and own the box. It's empty then: no keys, no apps, no data. The owner would see setup fail, or a tailnet that isn't theirs, and reflash. We accept that on a home network. Sold hardware can do better.
- **Android:** going by Android's docs, it resolves `.local` names, but not over a VPN, and Tailscale is one. So `pond-flash` prints, beside the code, to pause Tailscale on the phone until the box has joined. To test on real phones, iPhones included.

Setup needs Ethernet. `pond-flash` could also write Wi-Fi details to the boot partition, later.

## Getting back in

Everything goes through the tailnet and a paired device, so losing either locks the owner out.

- **Key expiry:** Tailscale keys last 180 days unless expiry is turned off for the machine. Setup waits, as it does for HTTPS, until the owner turns it off, and lets them go on anyway with a button that says what it costs: a Pond signed out of Tailscale needs its recovery code, as below. The screen, and the Pond's page in Settings, warn while the box's key still has an expiry date, which Tailscale's status reports, and within two weeks of it an alert does too.
- **The recovery code** shows once on the owner page, right after pairing, so it reaches the owner over HTTPS. Mayfly keeps its hash. It works once, and a new one shows after.

| What happened | Way back |
|---|---|
| Every owner device is gone: lost, or its browser's storage wiped, which Safari does after 7 days unused unless the page is on the Home Screen | From any device on the tailnet, the recovery code pairs a new owner device |
| The box is off the tailnet: its key expired, or the machine was removed | The box opens the setup page on the LAN again, two minutes after Tailscale says it needs to log in. The page takes the recovery code, which Mayfly checks, and joins the tailnet again. It pairs nothing, and apps and data stay |
| The recovery code is lost too | Reflash, and restore from the off-box backup |

Reopening the setup page is the one case where something listens on the LAN after first boot. Only a box signed out of Tailscale does it, `pond-recovery-watch` asks Tailscale every ten seconds, and the page does nothing without the recovery code. It closes once the box is back on a tailnet. The screen says where to go. CI's VM is signed out as an expired Pond is: its page opens, takes no setup code and no wrong recovery code, and closes again. Not proven: joining a tailnet again from it, and that Mayfly serves its pages again afterwards, which the unit starts it again to make sure of. The new machine takes the old one's name only if the old one is removed from the admin console first, which the page says.

## Updates and rollback

```mermaid
flowchart LR
  ci["CI builds and signs<br/>pond:1.2.0"] --> tag["stable tag moves"]
  tag --> pull["During the day:<br/>download, check signature"]
  pull --> prep["Pull the images the new<br/>Mayfly pins, save its state"]
  prep --> reboot["03:00 UTC: reboot<br/>into the new image"]
  reboot --> checks{"Health checks"}
  checks -->|pass| good(["Marked good"])
  checks -->|"fail 3 boots"| back(["Previous image<br/>owner is told"])
```

- **Channels:** `stable` and `beta` tags on `ghcr.io/mayfly-labs/pond`. Every push to `main` that passes CI moves `beta`. A version tag, `vX.Y.Z`, moves `stable` to that commit's very image, by its digest, and the release attaches the appliance made and booted from it. On `main`, CI's VM check and appliance boot the image its proof kept, which is the one it signs, so what ships is what was checked. CI signs with a key pair through `podman push`, and the box's container policy refuses an image without the signature. The policy can list two keys, so a key can be replaced. Boxes pull without signing in, so the image is public.
- **Fedora's fixes** ship without a commit. CI builds on the newest `fedora-bootc:45` and labels the image with its digest. Fedora rebuilds that base every day, so each night CI asks the published `beta` whether Fedora has a critical or important update it lacks, and only then builds, proves and publishes a new one. A box reboots for a fix, not for each day's base. `beta` only moves forward: a night's build that ends after a newer commit's push leaves `beta` on the newer one.
- **When:** `fedora-bootc` turns on bootc's own timer, which reboots whenever it finds an update, every 8 hours. We replace it: `bootc upgrade --download-only` three times a day, then `--from-downloaded --apply` at 03:00 in the time zone the owner's phone gave at setup, UTC until then. A reboot before then, such as a power cut, stays on the old image. Built, and CI downloads a signed image with it, and switches to one. *Not built yet*: the owner page setting the time and the channel, pausing updates, or updating now.
- **Health checks** cover what an update can break, not the apps: `tailscaled` runs, Podman works for `mayfly`, Mayfly answers `/healthz`. Being signed in to Tailscale counts only if the box was before the update, so an expired key never rolls back a good image. Nor does a broken app.
- **A rolled-back image isn't tried again.** A greenboot failure script writes the digest of the image that failed to `/var/lib/pond/failed-images`, and `pond-update-apply` skips, rather than fails, when the image staged for the night is one of them. The screen says so. CI's VM stages the failed image again and sees it skipped. A boot that fails for another reason also writes its image down, which does no harm: an image that runs is never staged again.
- **Before rebooting** (*not built yet*) the update pulls the runtime, Dex and oauth2-proxy images the new Mayfly pins, so a box that loses the internet after an update still runs its apps. bootc's own way of doing this works only for root's images, so the update pulls them as `mayfly`.
- **`/var` doesn't roll back**, so apps' data and Mayfly's state stay as they are. The update should save Mayfly's state first, and an older Mayfly that finds state from a newer one puts that copy back. The copy is minutes old, since the rollback follows the reboot. App records need nothing: by the contract, every version reads them. Saving the state, and the version on it that tells an older Mayfly to put it back, are *not built yet*.
- **No going back by hand.** Days later the saved copy would be stale, and putting it back would lose every change since. A bad release that passes its checks is fixed by the next one.
- **`/etc` does roll back**, so the owner's choices, such as the update time, live in `/var`.
- **The Pi's boot partition** (*not built yet*) isn't bootc's. The image carries the firmware, U-Boot and device trees, and the box copies them across only when they change, after a boot is marked good. A power cut during that copy could leave the Pi unbootable, so how to copy safely is for the hardware work.
- **After an update** (*not built yet*) Mayfly runs the apps again, as the extension does, so a fix to how apps run reaches them.

## The owner page

The owner page is Mayfly's tab itself, the page Podman Desktop shows, served at the Pond's address on the tailnet name, so one icon on a phone's Home Screen opens everything the owner can do. A small bridge stands in for Podman Desktop: it sends what the page asks over the paired device's token, and opens links and fills the clipboard itself, inside the tap, where browsers allow it. Every device a Pond pairs is the owner's, and asks and hears all the tab does: the phone at setup, then any other from Settings on one already paired, which shows a QR code for its camera or, where the browser can share, sends it the link. A laptop's browser on the tailnet pairs the same way. A Pond pairs no phone for making apps alone, as a laptop does: the page at its address is the owner's. The first release served it at `/owner/`, whose links still lead there.

On a phone's screen an app's actions sit in one row and its popovers open as a sheet along the bottom.

| Today on the computer | On the Pond |
|---|---|
| Models and API keys | Owner page. Keys can be replaced, never shown |
| People, sharing and passwords | Owner page. A new password shows once |
| The mail account | Owner page. Its password can be replaced, never shown |
| Developer mode: code, versions, logs, usage | Owner page |
| `/remove`, `/rename`, `/model` | Owner page. Remove asks for the app's name |
| Removing Mayfly | **Reset this Pond**: apps, data, keys and pairings go, the box leaves the tailnet and first boot starts again. Off-box backups stay |
| | New: updates, backups, paired devices, a new recovery code, Tailscale status, restart and shut down |

A lost owner's phone can do what the owner can until it's forgotten from another device or removed from the tailnet. Its lock screen stands where the laptop's does today.

## The owner's shell

A Pond is its owner's, so they can look inside it: a shell, as root or as `mayfly`, to debug and to explore. It is off until they ask, so a Pond still has nothing listening on the home network, and what is on is theirs alone.

- **Turning it on.** Mayfly's Settings has a Shell section that takes public keys, one a line, and turns the shell on, and off again. Mayfly runs the owner's apps, so it doesn't turn the shell on itself: it leaves a request for the Pond's root helper, which checks it and does it.
- **What listens.** `sshd` with the Pond's own settings in [`sshd_config`](../os/rootfs/usr/lib/pond/sshd_config): keys only, for `root` and `mayfly` alone, no password, no forwarding. The policy pins each of those settings, and that the file says nothing of where it listens or what it takes beyond them. The unit starts only while a key is given, on the box's addresses on its tailnet, which it looks up when it starts and waits for, and nowhere else. The firewall lets in Tailscale's ranges and no other network, for as long as it runs.
- **Two accounts, one key.** `root` is for the whole Pond. `mayfly` runs Mayfly and every app, so signing in as it is the way to look at them with Podman without being root. Its login shell is bash only while the shell runs and `nologin` again after, set by the shell's unit, so a Pond set up before gets it too: `sysusers` leaves an account that exists as it is. Root keeps its name, which SELinux, systemd and the rest assume.
- **Its keys and its fingerprint** are under `/var/lib/pond/shell`, so a rollback, which puts `/etc` back, keeps the host key the owner already trusts.
- **The helper** is `pond-control`, a root service that a path unit starts when Mayfly leaves a file in `/var/lib/pond/ask/requests`. Mayfly writes the file in `staging`, beside it, and renames it in; the two folders are Mayfly's, and their parent is root's, so Mayfly can't swap one for a link elsewhere. The helper takes three files and a few things: the shell on and off, update now, restart and shut down. It opens each without following a link, only if `mayfly` made it and it is small, checks it, answers in `/run/pond/results`, and removes it. A key with options of its own, such as a `command=`, a private key and a link are refused.
- **How the Pond is doing** reaches Mayfly the other way: the screen's service already gathers it every ten seconds as root, and also writes it, with no secret in it, to `/run/pond/status.json`, for Settings to show.
- **What it costs.** The helper trusts Mayfly's user to ask, so a shell as `mayfly` is no barrier against whoever holds the owner's key. If an app escaped its pod and became `mayfly`, it could ask for the shell with a key of its own, and a computer on the owner's tailnet with that key would get a root shell. Settings shows the fingerprint of each key the shell takes, so the owner can see one they didn't give. We accept it: that app could already read the owner's keys and every app's data, and what it asks for reaches only the tailnet.

## Backups

Built, restoring included.

- **What:** Mayfly's state, the files people attached, and each app's records, copied the way Mayfly copies them before a deploy, so a copy is whole even while the app writes. Images aren't backed up: Mayfly builds them again from the code in its state.
- **Where:** a restic repository on S3-compatible storage the owner picks, such as Backblaze B2, Cloudflare R2 or a NAS. The owner page takes the storage's address, the bucket and its keys, and never shows a key back. Mayfly stages what it backs up in its own folder, hands restic the keys in its environment, and keeps where the backups go out of the backup.
- **The password:** restic encrypts everything, saved keys included. The owner chooses it, and keeps it with the recovery code: without it nobody can read the backups, us included. The box keeps it too, to back up each night.
- **When:** at once when set up, then every night at about 02:00, an hour before the update, which waits for a backup still going. Seven nights, four weeks and six months are kept. The owner page shows how the last one ended, and so does the Pond's screen. A failed one, or none for two days, [alerts](#alerts) the owner's devices.
- **Restore:** from Settings on a new box with no apps, once it's set up, so the storage's keys and the password cross the tailnet alone, never the home network. The owner gives the storage and the password, and Mayfly puts back the state, each app's records, the files, the saved keys and the settings, then builds and runs each app again. The new box's paired devices and recovery code stay, and the old box's don't come over. The new box gets a new tailnet name until the owner removes the old machine and renames the new one `pond`. Offering it at first boot is *not built*.

## Alerts

Built, in Mayfly. No alert has reached a real phone yet.

- **Off until asked for,** device by device. A Pond with no device asking sends nothing and looks for nothing.
- **What:** a part of the Pond whose light is red, as root already writes it for Settings, and an app that should be running and isn't. Amber isn't enough. One is told once it has lasted five minutes, since apps are briefly down as they start, and told again only after it has been gone as long.
- **How:** Web Push, to the browser's own push service, so the phone needs no app and hears even when it is off the tailnet, as when the Pond's key has expired. The message is encrypted for that browser alone ([RFC 8291](https://www.rfc-editor.org/rfc/rfc8291)) and signed with a key the Pond makes for itself, so the service sees when a Pond writes to a device, not what it says.
- **Where to:** the address the browser gives, only if it is Chrome's, Firefox's, Safari's or Edge's push service, so a page can't have the Pond call anything else. A device that is forgotten stops getting them.
- **Not in the backups:** a new Pond's devices turn alerts on for themselves.

## Security

- **Checked, not trusted.** [`policy/`](../policy) pins what the image is: the packages it adds to Fedora's, the units that start, its setuid files and capabilities, its accounts and its firewall. A change to any of them fails the build until someone has read it and written it down there.
- **Three gates, as on a laptop.** The tailnet decides which devices connect, pairing decides which of them are the owner's, and Dex still signs people in to every app.
- **No way in but the page, and the owner's shell.** The image's SSH server is off until the owner gives a key, and no account has a password. Tests run in a VM, which hands the box a unit to run as a systemd credential, through its virtual firmware.
- **The SSD isn't encrypted.** A Pi has no TPM to hold the key, and a key on the same SSD protects nothing. Whoever takes the box reads what's on it: API keys, the mail password, sign-in passwords, the box's Tailscale key, and the bucket's keys and backup password, so the backups too. The owner removes the machine from the tailnet and changes the rest. We accept that on a Pi. An x86 box with a TPM could encrypt.
- **The container policy refuses by default,** and takes the Pond's image only signed with its key. bootc won't update from a system whose policy accepts anything by default, so the default has to be `reject`, and `image.rego` holds it there. Images already in a machine's own storage, which is where the installer reads the image it installs from, are accepted: CI found `bootc install` rejected by a policy that left them out. Mayfly's own pulls, the images its apps are built on, use an accepting policy in `mayfly`'s home, which Podman reads before the system's: a registry's image reaches mayfly's apps unchecked, as on a laptop, and never the operating system.
- **The setup page listens on every interface,** and answers a request to one of the box's tailnet addresses, in Tailscale's ranges, with a 404: the page is for the home network. It does nothing without the code.
- **Apps reach the home network,** as on a laptop, but a Pond is there around the clock. Mayfly doesn't restrict where a deployed app connects, by its non-goals.

## In a VM

The appliance is the Pi's image for x86_64, as a VMDK disk in an OVA that VirtualBox and VMware import. Nothing else changes: updates, rollback, the firewall and the policies are the same image's.

- **The setup code** shows on the VM's console, which a VM has and a Pi hasn't, in place of `pond-flash`: the setup page's address with the code in it, as a QR code for the phone's camera and as a link to type. Fedora's `qrencode` draws it in half blocks, 33 columns wide.
- **The screen** shows Mayfly's logo with a QR code beside it, above a login prompt no account can use. Before setup, the QR code and the link are the setup page's, with the box's address on the home network in case `pond.local` doesn't open, once the box has that address and the page answers. Until then it says what it waits on, the home network or the page, and shows no code, since a code that leads nowhere left the owner guessing. After it, they're Mayfly's page, for phones on the tailnet, with a light for each of Tailscale, Mayfly, this boot's health check, updates and the disk. A root service, `pond-screen`, gathers them every 10 seconds and writes them where the console's `agetty` reads its greeting, then has it print it again. It shows no secret: not the owner's account, and the setup code only before setup. It runs no program of its own on the console, so kmscon's SELinux domain stays as Fedora made it.
- **Networking** must be a bridged adapter, so phones on the home network see `pond.local`. The default NAT hides the VM from them.
- **Testing:** neither runs in GitHub's CI. QEMU boots the appliance there with the hardware they give a guest, a SATA disk and an Intel network card, and the owner tries the real thing once.

## On a PC

An x86_64 computer with UEFI, 4 GB of memory, a disk of 32 GB or more and Ethernet: a used office mini PC or a thin client does. The owner writes the installer to a USB stick with any imager, so nothing of ours needs raw access to their computer's disks.

- **The stick is the Pond.** Its disk is made from the same image by the same `bootc install`, with kernel arguments that boot `pond-install.target` in place of the Pond: no setup page, no network, no updates, nothing of Mayfly's. The installer's unit starts on that boot alone, which the policy holds it to.
- **What it asks.** The disks inside the computer are listed by size, name and what is on them. The owner types a number, then `delete`, a word typed alike on QWERTY, QWERTZ and AZERTY keyboards, since the stick reads any as a US one. A USB or removable disk is never offered, nor one with anything in use or smaller than 32 GB, so neither the stick nor a drive of backups can be erased whatever is typed.
- **What it does.** It hands its own image to Podman with `bootc image copy-to-storage`, then runs `bootc install to-disk` from it onto the chosen disk, holding the installed Pond to signed updates from `stable`. Nothing is fetched. The copy passes the image through a folder on the stick, which the Pond's containers policy refuses, so that one step has a policy of its own that takes a folder and Podman's storage and nothing from a registry.
- **After it.** The owner takes the stick out, and the Pond starts from the PC's disk and shows its setup QR code, as the appliance does. A PC has a screen, so `pond-flash` isn't needed for it: it would be for setting one up with no screen at all.
- **UEFI only.** A stick started the old way, as BIOS, says so and installs nothing. Secure Boot is untested.

## Models on the box

Built on 2026-12-03, and tried in CI's VM. No release carries it yet.

- **What:** in Mayfly's Settings, under Models, the owner chooses Hugging Face and runs the model on the Pond. They name a repository that has GGUF files and pick one that fits. Mayfly downloads it at a fixed commit, checks its SHA-256 and runs it with llama.cpp's server. There is no model server to install or set up. A model Hugging Face hosts is a provider too, with the owner's token.
- **Where it's built:** in Mayfly, so a laptop gets it too. Mayfly pins llama.cpp's image by digest, so the Pond pins it by pinning Mayfly. It is among the images a Pond pulls before it switches to a new Mayfly, so every Pond downloads it, about 310 MB, with a model or without.
- **How it's held:** as the apps are: no root, a read-only root filesystem, no Linux capabilities and a memory limit. It is off the apps' network, on loopback only, and answers only to a key Mayfly makes each time it starts it. Its file is mounted read-only.
- **Memory:** Mayfly offers only the files that fit beside the apps, keeping 2 GB for the rest. On a Pond with 4 GB that is a file of about 1 GB at most, and none of the repositories Mayfly suggests has one that small: the owner names a smaller model's.
- **Speed:** the model runs on the processor. How long an app takes to write on a mini PC is unmeasured, and so is whether a model that fits 4 GB writes an app that passes its trial.
- **Backups:** they leave the model's file out, and a restored Pond downloads it again.

## Hardware

A Raspberry Pi 5 Model B, an M.2 HAT and an NVMe SSD, on Ethernet. Flashing the SSD from a computer takes a USB enclosure for it.

At their limits, an app takes 384 MiB (the app 256, its two proxies 64 each), Dex 128, and a trial another 256. Leaving 1 GB for the system, a 4 GB Pi fits 7 apps at their limits and an 8 GB one 17. Most apps use far less, which we'll measure.

## Options considered

| Option | Catch | Verdict |
|---|---|---|
| Quadlet: each app's pod a systemd unit | Mayfly's engine owns its pods through `podman kube play`. A unit would be a second owner: systemd restarts a pod from its own YAML while Mayfly replaces it. What a unit adds, pods back at boot even when Mayfly isn't, `podman-restart.service` gives without one: `podman kube play` sets the `always` restart policy it looks for | **no**. Again if starting at boot proves flaky |
| USB SSDs | U-Boot can't reach USB on a Pi 5, which sits behind its RP1 chip | NVMe only, for now |
| The Pi firmware loading the kernel itself, with its tryboot A/B | USB SSDs would boot. No GRUB, so no greenboot, and we'd own the boot glue. The community projects doing it are marked unstable | later, if USB matters |
| Going back to the previous image by hand | The older Mayfly meets newer state, or puts back a stale copy and loses the changes since | no. Fix forward |
| Recovery by reflashing only | Nothing ever listens on the LAN after first boot, but an expired key costs everything since the last backup, and backups are optional | no |
| A passkey for removing things and changing secrets | A WebAuthn dependency, for a gap the phone's lock screen covers as the laptop's does today. The box's tailnet name could be its relying party | not in the first version |
| Mayfly in a container | It needs the user's Podman socket and Tailscale's CLI, the same access with more moving parts | no |
| The whole Pond as a privileged container on someone's server | Privileged is root on the host: an app that escapes its pod owns the server. The policies check our image, not the host's kernel, firewall or SELinux, and updates, rollback and a quiet LAN are the host's to give | no. A rootless one, or the pond shell on an existing Linux, for "your server, your security", later |
| A new owner page built on the phone page | Settings, people, models and developer mode written a second time | no. The tab's page, in a browser |
| A Tailscale auth key written by `pond-flash` | Nothing on the LAN at all, but setup moves to the computer and the key sits on the boot partition | later, as an option |
| HTTPS on the LAN, self-signed | The phone warns, and the owner learns to click through | no |
| Tailscale from its own repository | Its package is two releases ahead of Fedora's, 1.104 against 1.102, and Tailscale is the box's front door. But it's a second source of packages to trust | not yet. Worth another look |

## Verified and assumed

Checked on 2026-11-30.

| Claim | Status | How |
|---|---|---|
| Dex, oauth2-proxy and the Mayfly runtime, at the digests Mayfly pins, publish linux/arm64 | verified | `podman manifest inspect` on each digest |
| `quay.io/fedora/fedora-bootc` 43, 44 and 45 publish amd64 and arm64. `latest` is 45 | verified | `podman manifest inspect` |
| Fedora 44 and 45 boot a Pi 5 Model B from microSD or NVMe, not USB. 44 needed a workaround at release, fixed since in an update | verified, on paper | [Fedora's ARM lead](https://nullr0ute.com/2026/10/raspberry-pi-5-on-fedora/), and the F45 kernel config enables RP1, PCIe and NVMe |
| A Pi 5 boots from NVMe with its stock bootloader settings | assumed | Untested. Adapters that aren't HAT+ may need a setting |
| Fedora boots a Pi through U-Boot, and ships the Pi 5's device trees for the boot partition | verified | `bcm283x-firmware` on f45: `kernel=rpi-u-boot.bin`, and `bcm2712-firmware` installs `bcm2712*.dtb` to the ESP |
| U-Boot's chain on the Pi 5 ends in GRUB, so greenboot can count boots | assumed | Seen for openSUSE, only indirectly for Fedora. Test on hardware |
| bootc doesn't put Pi firmware on the boot partition or update it | verified | [bootupd #766](https://github.com/coreos/bootupd/issues/766), open, and AlmaLinux's Pi bootc images build their own |
| greenboot counts 3 failed boots, then rolls back with `bootc rollback`, given its rollback trigger | verified, in QEMU, on 2026-12-02 | greenboot-rs 0.16.6 in F45, from its source, and CI's VM: the first version of this row said it rolls back after 3 boots, and it didn't, for want of the trigger |
| bootc's update timer reboots on its own, every 8 hours, and is on in `fedora-bootc` | verified | bootc's unit files and the base image's presets |
| A downloaded update isn't applied by an unplanned reboot | verified | bootc's upgrade docs: not applied "until you explicitly apply it" |
| A rollback keeps `/var` and reverts `/etc` | verified | bootc's filesystem and rollback docs |
| bootc can pull images ahead for a rootless user | no | bootc: "none is planned" |
| The container policy can check a GitHub Actions keyless signature | no | Its source matches email identities only. Sign with a key pair through `podman push --sign-by-sigstore-private-key`. Test in CI |
| The container policy can list more than one key | verified | `keyPaths` in the policy's docs |
| `podman kube play` gives pods the `always` restart policy, and `podman-restart.service` ships as a user unit | verified | A throwaway pod on Podman 5.8.9, and Podman's Makefile |
| `podman-restart.service` brings Mayfly's pods back at boot | assumed | Show it in the VM |
| Mayfly's copy of an app's records is whole while the app writes | verified | `copyStore` in the runtime uses SQLite's `VACUUM INTO` |
| The controller and the phone server don't depend on Podman Desktop | verified | Their imports |
| Fedora bootc 45 brings Podman 6.2 and Avahi, and Fedora has `nodejs24` 24.22, Tailscale 1.102, greenboot 0.16, firewalld and restic 0.19 | verified | The image is built with all but restic |
| The image builds for x86_64 and aarch64, and both meet the same policy | verified | `pixi run check-image` on x86_64, and the aarch64 image built and checked under emulation |
| Fedora bootc turns on an SSH server, its own update timer, and a timer that tells Fedora's mirrors each week that the system exists | verified | The image's facts. The Pond turns all three off |
| dnf brings npm and more along with Node, unless weak dependencies are off | verified | The image's facts, before and after |
| greenboot's part of GRUB's configuration is in the image, where bootupd picks it up | verified | `08_greenboot.cfg` among bootupd's static configs |
| A Pond on a USB stick installs itself onto another disk with no network, and the computer starts it from there | verified, in QEMU, on 2026-12-02 | CI's VM with OVMF firmware, an NVMe disk and a USB drive: [`vm/installer.sh`](../vm/installer.sh). Not proven: any physical PC, its firmware, network card or Secure Boot |
| `bootc image copy-to-storage` is refused by a containers policy that refuses by default | verified, on 2026-12-02 | CI's first run of the installer: the image is passed as an `oci:` folder, which the policy rejected |
| grype can check the image for known vulnerabilities | no | It has no Fedora data: it matched none of the image's packages. `dnf check-upgrade --security` asks Fedora instead |
| Tailscale's operator can run Serve without root, and Tailscale works with SELinux enforcing | verified | Tailscale's docs. Only Tailscale SSH has trouble with SELinux |
| Tailscale keys expire after 180 days by default, and `tailscale status --json` reports the date | verified | Tailscale's docs, and `KeyExpiry` in its source |
| Mayfly works on Podman 6 | verified | Mayfly's CI runs its integration tests on Podman 6.2.1, rootless on Fedora 45: 50 of 50 pass |
| Fedora rebuilds `fedora-bootc:45` every day | verified | Quay's history of the tag: a new digest each day at about 11:30 UTC |
| Phones open `pond.local` | assumed | Android's docs say it does since late 2021, not over a VPN. Untested with Tailscale. Nothing from Apple says Safari does. Test both |
| A passkey works on the box's tailnet name | verified, on paper | `ts.net` is on the Public Suffix List. Untested in a browser |
| GitHub's arm64 runners work for private repos | verified | GitHub changelog, 2026-01-29: 2 vCPUs and 8 GB |
| Building a disk image needs root | verified | bootc-image-builder needs loop devices and mounts |
| A throwaway VM can stand in for root, so nothing on the host needs it | verified | CI's VM job makes the disk with `vm/disk.sh` and boots it, without root |
| The Pond boots in QEMU, passes its health check, brings a pod back after a reboot, serves the setup page as `pond.local`, and before setup lets in only TCP 80, over IPv4 and IPv6 | verified | CI's VM job |
| firewalld has its rules in place once systemd says it started | no | It takes its D-Bus name first: CI found LLMNR's port 5355 open for seconds after boot, and the setup page's port dropped as the rules loaded. NetworkManager and the setup page now wait for `firewall-cmd --state` |
| A unit's failing condition keeps systemd from starting what it requires | no | Avahi came back after setup, required by the setup page that didn't start. Avahi has the condition too |
| The health check passes on a slow box's first boot | no | VirtualBox on Hyper-V booted about six times slower than CI, and the appliance restarted until a boot passed: greenboot reboots a new box on a failed check too, three times. The check now gives Tailscale and Mayfly five minutes each, not a glance and a minute |
| The tab's page works as the owner page in a browser, on a phone's screen too | no | As an iPhone, 390 pixels wide, Share's popover opened past the screen's left edge, out of reach, and an app's actions took a third of the screen. The owner found it on a real phone. They now fit, as headless Chromium shows at 390 pixels with touch and at 1280, fed a Pond's state by a stand-in for Mayfly. Right after setup, the owner's iPhone showed Safari's "Load failed" on Mayfly's page until they reloaded it: a message the page sent found no way to Mayfly, and the page showed the browser's words and gave it up. It now sends it again for half a minute, with a key that has Mayfly act on it once, and says "Connecting to Mayfly…" until Mayfly answers, as Mayfly's unit tests show with requests that fail as Safari's do |
| A VM's screen shows the setup code | verified, in QEMU | CI's appliance check reads the QR code off a picture of the screen with `zbarimg`, and the setup page takes the code in it. The owner saw the link on VirtualBox's screen. The QR code on a real screen, read by a real phone, is still to try |
| The console prints the screen's colours and the logo's quarter blocks, and prints it again when it changes | verified, in QEMU, before setup | The owner's VirtualBox, its bridge passing nothing, showed the QR code and no address on the home network: a code that led nowhere, and no word why. CI's first pictures lacked the address too, after `pond.local` answered. The likely cause: the screen's first `agetty --reload` made `/run/agetty.reload` before the console's agetty had, with `/run`'s label, which SELinux doesn't let agetty watch. tmpfiles now makes it at boot with its own. Since b61ef43 the appliance check boots with the cable out and reads "waiting for the home network" off the screen with `tesseract`, then, cable in, sees it drawn again with the QR code and the line with the box's address, which the VM check finds is the box's. The screen after setup is only in unit tests and a preview drawn in a browser |
| The setup page, as mayfly in its sandbox, joins the box to a tailnet | verified, up to signing in | CI's VM sets the Pond up from outside: a wrong code refused, the right one taken, and the link Tailscale gives to sign in |
| The owner's shell is off until a key is given, then opens a root shell for that key alone on an enforcing Pond, takes no password and no other key, and only port 22 answers, on IPv4 and IPv6, until it is turned off | verified, in QEMU, on 2026-12-02 | CI's VM, which asks as mayfly would: a key with options is refused, a request that is a link is ignored, a key given opens a root shell with SELinux enforcing, a stranger's key and a password don't, a scan from the home network finds port 22 and no other port, and after turning it off nothing answers, nor after a reboot. The same key signs in as `mayfly`, which is not root, sees the running pod with Podman, can't read root's files and has no `sudo`; `mayfly`'s login shell is `nologin` before and after. Not proven: that it listens on and is reached over a real tailnet's own addresses, which CI has none of, so the VM's shell listens on the home network from a drop-in only root can make; and that it comes back at boot with a key given |
| Mayfly backs a Pond up with the packaged restic, on an enforcing Pond, and what it kept restores | verified, in QEMU, on 2026-12-02 | CI's VM runs an S3 server as a container of mayfly's, writes where to back up to as Mayfly keeps it, and starts `pond-backup.service` three times: the first makes the bucket and the repository, the second backs up to them again, and one with a key the storage refuses ends at once, saying why without the key. What was kept restores: the secrets and the records, without the keys that unlock the backup, and nothing staged is left behind. Not proven: a backup cut short and the next one clearing its lock, a provider's storage over the internet, apps with records, which the VM has none of, and the timer's own firing at its time |
| Mayfly restores an app and its records onto a Mayfly with no apps | verified, in Mayfly's CI, on 2026-12-02 | An integration test on Podman 5 and 6 keeps an app's saved state and export, removes the app, restores them, and signs in as the same owner to the same count. restic's part is tried with a stand-in |
| Opening a repository whose bucket isn't there keeps restic 0.19.1 retrying for a quarter of an hour, so Mayfly asks it to make one first | verified, on 2026-12-02 | CI's VM found a first backup still in `restic cat config` after two minutes. restic's source retries for 15 minutes on any S3 error it doesn't count as permanent, which a missing object and a refusal named `AccessDenied` are and a missing bucket isn't |
| The units that packages turn on under `usr/lib/systemd` are the same on x86_64 and aarch64 | verified, on 2026-12-02 | 101 on both, as CI's image proof printed them, now listed in `image.rego` |
| GitHub's arm64 runners can run VMs | no | `/dev/kvm` is there on `ubuntu-24.04` and not on `ubuntu-24.04-arm` |
| OpenSSH on `::` takes no IPv4 | verified, in QEMU, on 2026-12-02 | The probe of port 22 said `closed`, not `filtered`: the firewall's rule worked and nothing listened on IPv4, as OpenSSH sets `IPV6_V6ONLY`. A Pond lists the tailnet's two kinds of address |
| Root can read a file of a staged image before the reboot, and pull the images its Mayfly pins as mayfly | verified, in QEMU, on 2026-12-02 | `ostree cat` on the staged commit, which bootc says in its status. The VM pulls Dex's pinned image as mayfly from a list of its own, and sees a list with an entry that isn't a pinned image refused, with nothing failed. The policy now requires the Mayfly in the image to list its images, and the Mayfly pinned since 2026-12-02 does. Not yet: the chain end to end, from an `images.json` read out of a staged image to the pulls, since the `stable` image CI downloads is of a release before the list. The next release's download will be the first |
| Mayfly keeps its state before an update, and an older Mayfly puts it back when a rollback gives it a newer one's, or refuses to start with none | verified, in QEMU for the keeping and in Mayfly's unit tests for the rest, on 2026-12-02 | The update asks Mayfly on its socket, as CI's VM does: Mayfly writes `state.json.before-update` in its own folder, private to it, with the version that wrote it. The older Mayfly's putting back, and its refusal, are Mayfly's unit tests on a temporary folder. Not yet: a rollback on a Pond between two Mayflys that differ in their state version, since no release has changed it |
| The pond shell runs as an ordinary user, with its state, keys and mail account in files only it can read | verified | Run on Podman 5.8 with a stand-in for Tailscale: health, an owner's pairing link, pairing, and the owner page's Settings |
| bootc refuses to update from a system whose container policy's default is `insecureAcceptAnything`, when it was installed with `--enforce-container-sigpolicy` | verified, in source | `check_sigverify` in bootc's `ostree-ext`, on `main`: "containers-policy.json specifies a default of `insecureAcceptAnything`; refusing usage". It reads only the top-level `default`. 0.1.0 to 0.1.2 shipped that default, which the VM check never tried: no Pond of theirs could update. Found in review on 2026-12-01 |
| With a default of `reject`, a Pond downloads the signed image its channel names, and refuses an image from another registry | verified, in QEMU, on 2026-12-02 | CI's VM runs `bootc upgrade --download-only` against `stable`, which fetched 14 layers, 290 MB, and `podman pull` of another registry's image, which the policy refused. Not yet: the reboot into it |
| The Mayfly image the Pond pins was built by Mayfly's repository's CI | verified, on 2026-12-01 | `gh attestation verify oci://… --repo JGalego/mayfly`, which `check-image` now runs |
| A Pond switches to a downloaded image, stays on it if it is well, and rolls back from one that fails its health check | verified, in QEMU, on 2026-12-02 | CI's VM switches to a good image built from the one under test, then to one that fails: greenboot counts three failed boots and the Pond is back on the good one. The check uses `bootc switch` and a reboot, not the 03:00 timer. Found on the way: greenboot 0.16.6's trigger unit was never stopped at shutdown, so it never wrote the trigger, and no Pond could roll back. See the next row |
| greenboot's rollback trigger is written, and an image that failed isn't tried again | verified, in QEMU, on 2026-12-02 | Fedora's `greenboot-set-rollback-trigger.service` has no default dependencies and no conflict with anything that ends, so its stop, which writes the trigger, never ran: "Boot counter exhausted but no rollback trigger set - manual intervention required", on the bad image. A drop-in gives it `Conflicts=` and `Before=final.target`, as greenboot's `main` has. The failed image's digest is written down by a red.d script, and CI sees the Pond skip it when it is staged again |
| Setup ends when a device of the owner's has paired, with no one asking the page | verified, in unit tests | The setup page's server, run with stand-ins for Tailscale and Mayfly. The VM check marks setup done itself, so the real exit is still untried in QEMU |
| An update at "3 a.m." is at the owner's 3 a.m. | verified, in QEMU, on 2026-12-02 | The page sends the phone's zone, root takes it only if it is a name in the database, keeps it in /var, and sets it again at boot. CI's VM: Asia/Tokyo, with the timer next going off at 03:00:00 JST, and after a reboot too, and names that aren't zones leave it alone |
| A Pond signed out of Tailscale opens its page on the home network for the recovery code, and closes it when it is back | verified up to the code, in QEMU, on 2026-12-02 | CI's VM has no tailnet, so it is signed out as an expired Pond is: two minutes of "needs login" open the page, `pond.local` answers, only TCP 80 is open, a wrong recovery code and the first setup code are refused, the screen says where to go, and it closes and nothing answers. Not proven: a right code, rejoining a tailnet, and that Mayfly serves again after |
| Stopping a unit whose PID is init in its own namespace needs a handler | verified, in QEMU, on 2026-12-02 | `PrivatePIDs=yes` made the setup page's `systemctl stop` wait out its 90 seconds, for want of a SIGTERM handler: CI's VM had waited it out for a day without saying why. It exits with 143 on SIGTERM, which the units take as a clean stop and setup does not take as done |

| A model from Hugging Face runs on a Pond with 4 GB, as its owner asks from a device | verified, in QEMU on x86_64, on 2026-12-03 | CI's VM: a script on the box pairs as the owner's device, and Mayfly offers a 105 MB file of SmolLM2-135M, downloads it, runs it and shows what it writes for a new app, on an enforcing Pond. Its server runs as 65534 with a read-only root and a limit of 2.09 GB, of which it used 855 MB, on 127.0.0.1 alone, and refuses a wrong key. Nothing answers from the home network. The VM has no tailnet, so Mayfly is given a stand-in for Tailscale. The reply was stopped as it began. Not proven: an app that passes its trial, any larger model, speed, aarch64, a real PC, and a restored Pond downloading its model again |
| A Pond's alerts reach the browser that turned them on, and only it can read them | verified, in unit tests and a headless Chromium, on 2026-12-02 | The encryption gives RFC 8291's example, byte for byte. Chromium, on Mayfly's built page with stand-ins for its controller and the push service: alerts turn on, what would be sent opens with the browser's keys, the page's service worker shows it, and they turn off. Not yet: a real phone, or delivery through any push service |

## Decisions

Made on 2026-11-30, and after where dated.

| Question | Decision | Why |
|---|---|---|
| NVMe only? | Yes, for the first image | It's the path Fedora boots, and it keeps GRUB, so rollback works. USB SSDs wait for a boot path that can roll back |
| Which Fedora? | 45 from the start, with 44 as the fallback | No Pond ships before the pond shell does, so starting on 44 would only put off finding what Podman 6 breaks |
| Where does the setup code come from? | `pond-flash`, and a sticker on sold hardware | A flashed image can't carry a code of its own |
| How does a locked-out owner get back in? | The recovery code, and the setup page on the LAN again while the box is signed out of Tailscale | Key expiry is Tailscale's default and backups are optional, so reflashing alone would cost someone their data. It gives up "nothing on the LAN after first boot" for that one case |
| An unencrypted SSD? | Accepted on a Pi | It has no TPM, and a box with no screen can't ask for a passphrase at boot |
| Does a Pond pair phones for making apps alone? | No, every device it pairs is the owner's | Its page is the owner's, at one address. The phone paired at setup already does all the owner can, so a lesser kind of device guarded nothing and made the owner choose between two buttons and two addresses |
| A passkey for the owner's riskiest actions? | Not in the first version | The phone's lock screen covers the gap as the laptop's does today, and a dependency has to earn its place |
| The image's name? | `ghcr.io/mayfly-labs/pond` | Short, and the organisation already says Mayfly |
| Does a wrong setup code lock out the right one? (2026-12-01) | No | The code is 80 bits, so the lock stopped no guess and let any device on the home network keep the owner from setting up. Wrong codes are refused for a minute after five |
| May the owner go on past a key that expires? (2026-12-01) | Yes, with a button that says what it costs | Setup waited for nothing if Tailscale's status never said the key was safe, and the owner knows their tailnet |
| What does the container policy accept by default? (2026-12-01) | Nothing | bootc won't update otherwise. Mayfly's pulls keep an accepting policy in mayfly's home |
| May a model run on the box? (2026-12-03) | Yes, where it fits | The first design said never, because a Pi can't run a useful one. The first Ponds are PCs, which can have the memory for one, and a model at home keeps requests and code there |

## Plan

1. ~~This design, reviewed.~~ Done.
2. An image for x86_64 and aarch64: Fedora bootc 45, Tailscale, Avahi, firewalld, no SSH server, the `mayfly` user and Mayfly's pond shell, copied from its published image at a pinned digest. Done, and held to [`policy/`](../policy) for both. Booting it in QEMU on x86_64, in [`vm/`](../vm), passes in CI.
3. CI building both architectures natively, on `ubuntu-24.04` and `ubuntu-24.04-arm`, and booting the x86_64 image. Done.
4. The mayfly repo's changes. Done, and published as the signed image this repo pins: the shared controller, owner's devices and the recovery code, the owner page with the Pond's wording and settings, at the Pond's own address for every device of the owner's and fitted to a phone's screen, signing in to apps through any OpenID Connect provider the owner adds (Mayfly's `docs/design/sign-in-providers.md`), [alerts](#alerts), the pond shell, and its tests on Podman 6.
5. The setup page's real flow, checked by CI's VM up to the link Tailscale gives, and ending by itself once the owner has paired. Updates downloaded by day and switched to at 03:00 UTC. Signing with the owner's key, enforced at install, with a container policy that refuses by default so bootc can update. Done, with the download of a signed update proved in CI's VM since 2026-12-01.
6. The VM appliance, made and booted as VirtualBox would run it in CI, and attached to each release. Done. Then, on a Pi, the Pi disk image.
7. Done on 2026-12-02: CI boots an image that is well and one that fails its health check, and sees the first stay and the second rolled back, and the Pond remember the one that failed. Still to do: a beta that soaks before `stable` moves, once a Pond follows `beta`, since until then waiting finds nothing, and the timer's own switch at its time, which the check does with `bootc switch` and a reboot instead.
8. Done on 2026-12-02, up to joining a tailnet again: a Pond signed out of Tailscale opens its page for the recovery code, and CI sees it open, refuse what it should and close. The screen, and the Pond's page in Settings, warn while the key is set to expire. Still to do: a real tailnet to rejoin in CI or by the owner, before the first key expires, 180 days after a Pond is set up with expiry on.
9. Backups are done, each night to S3-compatible storage with restic, and restoring them onto a new box from Mayfly's Settings. Still to do: a restore of a real Pond's backup, and offering one at first boot.
10. The Pond's time zone is done, from the owner's phone at setup. The Pond section of the owner page is done: its lights, Update now, restart, shut down and the shell. Still to do there: the update's time and channel, pausing updates, and the zone.
11. The USB installer for a PC's own disk is done, tried in a VM on 2026-12-02. Still to do: a physical PC, and one with Secure Boot on. Then `pond-flash`, for a PC with no screen. An aarch64 appliance for Macs with Apple Silicon, which gives the aarch64 image its first boot. GitHub's arm64 runners have no KVM, so CI would boot it emulated, slowly, or it is booted on a Mac by hand. The Pi disk image waits, with no Pi to try it on.
12. Smaller: the publish job runs in a `publish` environment that deploys from `main` alone; the signing key is still a repository secret until the owner moves it there. A sign-in with Headscale is not the small step it looked: the Pond's HTTPS comes from Tailscale Serve's certificates, which another control server doesn't give. Not to do: clearing out the `ci-` tags, which are the children of the published image lists, and deleting one breaks an image a Pond would pull.
13. [Models on the box](#models-on-the-box). Done on 2026-12-03, as far as CI's VM can show. Still to do: a release, a physical PC, its speed, and finding which small model writes apps.
