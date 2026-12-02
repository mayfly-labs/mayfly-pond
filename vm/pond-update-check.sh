#!/bin/bash
# Runs inside the Pond at each boot of vm/update-check.sh, which hands it over as a systemd credential, and says what it finds on
# the console, where vm/update-check.sh reads it. Which boot this is, it tells from the image that's booted and a step kept in /var:
#   start  the Pond as built. It takes in two images from the VM's second disk, and switches to the good one;
#   good   the good update stayed, its health check passed. It switches to the bad one, which fails its check;
#   bad    boots of the bad image, which greenboot fails and reboots, and then rolls the Pond back to the good one, where it
#          finds the bad image remembered, and that the night's update skips it.
set -uo pipefail

readonly STATE=/var/lib/pond-update-check
readonly FAILED_IMAGES=/var/lib/pond/failed-images

say() { echo "POND-UPDATE $*"; }

failed() {
  say "FAILED $*"
  exit 1
}

# Which image this boot is of: what its test file says, or "original" for the one the check began with.
kind() { cat /usr/lib/pond-test-kind 2>/dev/null || echo original; }

# The digest bootc says is booted or staged ("booted", "staged"), or nothing.
digest() {
  bootc status --format=json | node-24 --eval \
    'let text = ""; process.stdin.on("data", (chunk) => (text += chunk)).on("end", () => console.log(JSON.parse(text).status?.[process.argv[1]]?.image?.imageDigest ?? ""));' "$1"
}

# greenboot's verdict on this boot: its checks ran, and the boot counts as complete.
health_check() {
  for _ in $(seq 400); do
    systemctl is-active --quiet boot-complete.target && break
    systemctl is-failed --quiet greenboot-healthcheck.service && break
    sleep 1
  done
  if ! systemctl is-active --quiet boot-complete.target; then
    journalctl --boot --no-pager --unit greenboot-healthcheck.service | tail --lines 30
    failed "the health check didn't pass"
  fi
}

# What greenboot did on this boot and the ones before, for the console, where CI keeps it: its verdict, what GRUB counts, and what
# bootc says is booted, staged and to go back to. A rollback that doesn't come is only explained by this.
what_greenboot_did() {
  local which=("$@")
  [[ "${#which[@]}" -gt 0 ]] || which=(-4 -3 -2 -1 0)
  echo "POND-UPDATE-DIAGNOSTICS grubenv: $(grub2-editenv list 2>&1 | tr '\n' ' ')"
  echo "POND-UPDATE-DIAGNOSTICS bootc: $(bootc status --format=json 2>&1 | node-24 --eval 'let t = ""; process.stdin.on("data", (c) => (t += c)).on("end", () => { try { const s = JSON.parse(t).status; console.log(JSON.stringify({ booted: s.booted?.image?.image?.image, bootedDigest: s.booted?.image?.imageDigest, staged: s.staged?.image?.imageDigest, rollback: s.rollback?.image?.imageDigest, rollbackQueued: s.rollbackQueued })); } catch (e) { console.log(t.slice(0, 300)); } });')"
  local boot
  for boot in "${which[@]}"; do
    journalctl --boot "$boot" --no-pager --quiet --output cat --unit 'greenboot*' --unit 'redboot*' --unit ostree-finalize-staged.service 2>/dev/null \
      | sed "s/^/POND-UPDATE-DIAGNOSTICS boot $boot: /" | tail --lines 25
  done
  systemctl list-units --all --no-legend 'greenboot*' 'redboot*' 2>&1 | sed 's/^/POND-UPDATE-DIAGNOSTICS unit: /'
  find /usr/lib/greenboot /etc/greenboot -maxdepth 3 -name '*.sh' 2>&1 | sed 's/^/POND-UPDATE-DIAGNOSTICS files: /'
}

# Switches to an image in the machine's own storage, which is where the VM's second disk put them, and reboots into it.
switch_to() {
  say "switching to $1"
  bootc switch --transport containers-storage "localhost/$1:latest" || failed "bootc couldn't switch to $1"
  what_greenboot_will_do
  systemctl reboot
  # The reboot is on its way.
  sleep 600
  failed "the reboot into $1 never came"
}

# With an update staged and the reboot not yet begun: what greenboot's rollback trigger needs, which it writes as the Pond shuts
# down. It rolls back only when GRUB's environment has been given one, and says so only at the end of three failed boots.
what_greenboot_will_do() {
  local out="POND-UPDATE-DIAGNOSTICS staged:"
  echo "$out staged digest: $(digest staged)"
  echo "$out units: $(systemctl is-active greenboot-set-rollback-trigger.service ostree-finalize-staged.service 2>&1 | tr '\n' ' ')"
  systemctl cat greenboot-set-rollback-trigger.service 2>&1 | sed "s/^/$out unit file: /"
  echo "$out grubenv before: $(grub2-editenv list 2>&1 | tr '\n' ' ')"
  # What the unit's stop would do, now, with the update staged, and loud: then undone, so the reboot shows what happens alone.
  RUST_LOG=debug /usr/libexec/greenboot/greenboot set-rollback-trigger 2>&1 | sed "s/^/$out set-rollback-trigger: /"
  echo "$out grubenv after: $(grub2-editenv list 2>&1 | tr '\n' ' ')"
  mount -o remount,rw /boot 2>&1 | sed "s/^/$out remount: /"
  grub2-editenv - unset greenboot_next_deployment_id greenboot_rollback_trigger fallback 2>&1 | sed "s/^/$out unset: /"
  mount -o remount,ro /boot 2>&1 | sed "s/^/$out remount: /"
  echo "$out grubenv undone: $(grub2-editenv list 2>&1 | tr '\n' ' ')"
}

mkdir --parents "$STATE"
step="$(cat "$STATE/step" 2>/dev/null || echo start)"
say "step $step, image $(kind)"

case "$step" in
  start)
    [[ "$(kind)" == original ]] || failed "the first boot is of the $(kind) image"
    health_check
    say "original image $(digest booted)"
    # The Pond's policy refuses what is not its own signed image, an archive on a disk too, and rightly: for these loads alone the
    # test gives Podman a policy of its own that takes them.
    printf '{"default": [{"type": "insecureAcceptAnything"}]}\n' >/run/pond-update-check-policy.json
    for kind in good bad; do
      podman load --quiet --signature-policy /run/pond-update-check-policy.json --input "/dev/disk/by-id/virtio-$kind" >/dev/null 2>"$STATE/load.log" \
        || failed "the update disk for the $kind image didn't load: $(tail --lines 3 "$STATE/load.log")"
    done
    say "images loaded"
    echo good >"$STATE/step"
    switch_to pond-good
    ;;
  good)
    [[ "$(kind)" == good ]] || failed "after switching to the good update, this boot is of the $(kind) image"
    health_check
    say "good update stayed, and its health check passed"
    echo bad >"$STATE/step"
    switch_to pond-bad
    ;;
  bad)
    case "$(kind)" in
      bad)
        # greenboot fails this boot and reboots, until it has tried enough, and goes back.
        boots=$(( $(cat "$STATE/bad-boots" 2>/dev/null || echo 0) + 1 ))
        echo "$boots" >"$STATE/bad-boots"
        say "bad boot $boots: its health check fails"
        what_greenboot_did
        # Again once greenboot has had time to finish this boot, which is where it says what it does when the counter has run out.
        sleep 45
        say "greenboot, once it had finished this boot"
        what_greenboot_did 0
        ;;
      good)
        health_check
        say "rolled back from the bad update to the good one, after $(cat "$STATE/bad-boots" 2>/dev/null || echo 0) bad boots seen"
        remembered="$(cat "$FAILED_IMAGES" 2>/dev/null)" || failed "the Pond didn't write down the image that failed"
        [[ "$remembered" == sha256:* ]] || failed "the Pond wrote down '$remembered', not a digest"
        [[ "$remembered" != "$(digest booted)" ]] || failed "the Pond wrote down the image it is on, which is good"
        say "remembered that $remembered failed"
        # As the night's download does: the bad image comes again, and the Pond must not switch to it.
        bootc switch --transport containers-storage localhost/pond-bad:latest || failed "bootc couldn't stage the bad image again"
        [[ "$(digest staged)" == "$remembered" ]] || failed "the staged image, $(digest staged), isn't the one that failed, $remembered"
        allowed=0
        node-24 /usr/lib/pond/failed-image.mts allow || allowed=$?
        [[ "$allowed" -eq 3 ]] || failed "the Pond would switch to the image that failed, as failed-image.mts exited $allowed, not 3"
        systemctl start pond-update-apply.service || failed "pond-update-apply.service failed, where it should have been skipped"
        sleep 5
        [[ "$(kind)" == good && "$(systemctl is-system-running)" != stopping ]] || failed "the Pond switched to the image that failed"
        say "failed image not tried again"
        ;;
      *) failed "after the bad update, this boot is of the $(kind) image" ;;
    esac
    ;;
  *) failed "unknown step $step" ;;
esac
