#!/bin/bash
# Runs inside the Pond at each boot of vm/check.sh, which hands it over as a systemd credential, and says what it finds
# on the console, where vm/check.sh reads it. Three boots, kept track of in /var:
#   1. the health check passes and a pod starts. The box waits while its network is looked at from outside, marks setup
#      done, as the setup page will, waits again, and reboots;
#   2. the pod is back, setup stays done, and the box waits to be shut down;
#   3. with the memory of the smallest Pond, a model runs on it.
# vm/check.sh says when it has looked, at the home network's router.
set -uo pipefail

readonly STATE=/var/lib/pond-check

# The kernel prints to the console this script's words go to, and has printed over the middle of a line vm/ waits for: from here
# on it prints only what is worse than a notice. Its log keeps the rest.
dmesg --console-level warn

say() { echo "POND-CHECK $*"; }

failed() {
  say "FAILED $*"
  exit 1
}

as_mayfly() {
  runuser --user mayfly -- env --ignore-environment PATH=/usr/bin HOME=/var/home/mayfly XDG_RUNTIME_DIR="/run/user/$(id --user mayfly)" "$@"
}

pod_state() { as_mayfly podman ps --filter name=pond-check-pause --format '{{.State}}'; }

# Waits for vm/check.sh to say it has done what it does from outside, which it says at the home network's router.
word() {
  local router
  router="$(ip route show default | awk '{ print $3; exit }')"
  for _ in $(seq 900); do
    [[ "$(curl --silent --max-time 2 "http://$router:8000/")" == "$1" ]] && return
    sleep 1
  done
  failed "vm/check.sh never said $1"
}

# What vm/check.sh says after a word and a space, such as a key to give the shell, once it says it.
heard() {
  local router text
  router="$(ip route show default | awk '{ print $3; exit }')"
  for _ in $(seq 900); do
    text="$(curl --silent --max-time 2 "http://$router:8000/")"
    if [[ "$text" == "$1 "* ]]; then
      printf '%s' "${text#"$1 "}"
      return
    fi
    sleep 1
  done
  failed "vm/check.sh never said $1"
}

# Asks the Pond's root helper for something, as Mayfly does: a file made in staging and renamed into requests, by the user mayfly.
# Waits for its answer, which is the helper's own JSON, and prints it.
ask() {
  local file="$1" id="$2" body="$3" answer
  rm -f "/run/pond/results/$file"
  # The inner shell expands its own $0, which is the file name: shellcheck is right that this shell doesn't.
  # shellcheck disable=SC2016
  printf '%s' "$body" | runuser --user mayfly -- sh -c 'cat >"/var/lib/pond/ask/staging/$0" && mv "/var/lib/pond/ask/staging/$0" "/var/lib/pond/ask/requests/$0"' "$file" || failed "mayfly couldn't leave a request"
  for _ in $(seq 60); do
    answer="$(cat "/run/pond/results/$file" 2>/dev/null)"
    [[ "$answer" == *"\"id\":\"$id\""* ]] && { printf '%s' "$answer"; return; }
    sleep 1
  done
  failed "the helper didn't answer the request $id"
}

# mayfly's login shell, as the account database has it.
mayfly_signs_in_with() { getent passwd mayfly | cut --delimiter=: --fields=7; }

# The owner's shell, as vm/check.sh sees it from the home network. A VM has no tailnet, so the shell listens on every address, IPv4
# and IPv6 apart as sshd keeps them, and lets the home network in, which only root can set, in a drop-in that a Pond has no use for.
shell_check() {
  local key
  [[ "$(systemctl is-enabled sshd.service 2>&1)" != enabled ]] || failed "sshd is turned on by the image"
  [[ "$(mayfly_signs_in_with)" == /usr/sbin/nologin ]] || failed "mayfly can sign in before the owner asked: its shell is $(mayfly_signs_in_with)"
  systemctl is-active --quiet pond-shell.service && failed "the shell runs before the owner asked for it"
  mkdir --parents /etc/systemd/system/pond-shell.service.d
  printf '[Service]\nEnvironment="POND_SHELL_LISTEN=0.0.0.0,::" "POND_SHELL_SOURCES=192.168.77.0/24,fe80::/10"\n' >/etc/systemd/system/pond-shell.service.d/check.conf
  systemctl daemon-reload

  # What isn't a key, and what only looks like a request, turns nothing on.
  [[ "$(ask shell.json bad1 '{"id":"bad1","action":"enable","keys":["command=\"reboot\" ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIAcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcH"]}')" == *'"ok":false'* ]] || failed "the helper took a key with options"
  [[ ! -e /var/lib/pond/shell/authorized_keys ]] || failed "a key that was refused is in place"
  runuser --user mayfly -- sh -c 'printf "%s" "{\"id\":\"link1\",\"action\":\"restart\"}" >/var/home/mayfly/evil.json && ln -s /var/home/mayfly/evil.json /var/lib/pond/ask/staging/power.json && mv /var/lib/pond/ask/staging/power.json /var/lib/pond/ask/requests/power.json'
  for _ in $(seq 30); do [[ -e /var/lib/pond/ask/requests/power.json || -L /var/lib/pond/ask/requests/power.json ]] || break; sleep 1; done
  [[ ! -L /var/lib/pond/ask/requests/power.json ]] || failed "the helper left a request that was a link"
  [[ ! -e /run/pond/results/power.json ]] || failed "the helper answered a request that was a link"
  say "shell refuses what isn't a key, and a request that is a link"

  key="$(heard shell)"
  [[ "$(ask shell.json on1 "{\"id\":\"on1\",\"action\":\"enable\",\"keys\":[\"$key\"]}")" == *'"ok":true'* ]] || failed "the helper didn't turn the shell on"
  for _ in $(seq 60); do
    systemctl is-active --quiet pond-shell.service && ss --no-header --listening --tcp --numeric | awk '$4 ~ /:22$/ { found = 1 } END { exit !found }' && break
    sleep 1
  done
  if ! systemctl is-active --quiet pond-shell.service; then
    journalctl --boot --no-pager --unit pond-shell.service | tail --lines 30
    failed "the shell didn't start"
  fi
  # The same lights Mayfly shows, with the shell's state: it reads this file, as mayfly.
  for _ in $(seq 40); do
    [[ "$(runuser --user mayfly -- node-24 --eval 'try { console.log(JSON.parse(require("node:fs").readFileSync("/run/pond/status.json", "utf8")).shell.running) } catch { console.log("none") }')" == true ]] && break
    sleep 1
  done
  [[ "$(runuser --user mayfly -- node-24 --eval 'console.log(JSON.parse(require("node:fs").readFileSync("/run/pond/status.json", "utf8")).shell.keys.length)')" == 1 ]] || failed "mayfly can't read that the shell is on, with one key"
  [[ "$(mayfly_signs_in_with)" == /bin/bash ]] || failed "mayfly can't sign in while the shell is on: its shell is $(mayfly_signs_in_with)"
  say "shell on, and status tells mayfly so"
  listeners
  word shelled

  [[ "$(ask shell.json off1 '{"id":"off1","action":"disable"}')" == *'"ok":true'* ]] || failed "the helper didn't turn the shell off"
  for _ in $(seq 30); do systemctl is-active --quiet pond-shell.service || break; sleep 1; done
  systemctl is-active --quiet pond-shell.service && failed "the shell runs after the owner turned it off"
  [[ ! -e /var/lib/pond/shell/authorized_keys ]] || failed "the owner's key is still in place"
  [[ "$(mayfly_signs_in_with)" == /usr/sbin/nologin ]] || failed "mayfly can still sign in with the shell off: its shell is $(mayfly_signs_in_with)"
  say "shell off"
  listeners
}

# What the screen says of the backups, once it says what's asked for.
screen_backups() {
  for _ in $(seq 40); do
    grep --quiet "Backups .*$1" /etc/issue.d/pond.issue 2>/dev/null && return
    sleep 1
  done
  failed "the screen doesn't say of the backups \"$1\": it says $(grep --text Backups /etc/issue.d/pond.issue)"
}

# The screen's service, as root and under SELinux, reads what Mayfly's user wrote of a backup in Mayfly's own folder, and follows
# no link it finds there. The file is written here as Mayfly writes it.
backup_light_works() {
  local file=/var/home/mayfly/.local/state/mayfly/backup-status.json
  screen_backups "None yet"
  as_mayfly sh -c "printf '{\n  \"at\": %s000,\n  \"problem\": \"Fatal: refused\"\n}' \"\$(date +%s)\" >$file" || failed "mayfly couldn't write how a backup ended"
  screen_backups "The last one failed"
  as_mayfly sh -c "printf '{\n  \"at\": %s000,\n  \"problem\": null\n}' \"\$(date +%s)\" >$file" || failed "mayfly couldn't write how a backup ended"
  screen_backups "Last done"
  as_mayfly ln --symbolic --force /etc/shadow "$file" || failed "mayfly couldn't put a link where its backups' status goes"
  screen_backups "Can't tell"
  rm -f "$file"
  screen_backups "None yet"
  say "backup light: the screen follows what Mayfly wrote of the last backup, and no link in its place"
}

# What Mayfly and the model's server logged, for when a model doesn't run.
model_said() {
  journalctl --boot --no-pager _SYSTEMD_USER_UNIT=mayfly.service | tail --lines 20
  as_mayfly podman ps --all
  as_mayfly podman logs --tail 30 mayfly.model-llama 2>&1
}

# A model from Hugging Face, run on the Pond by the Mayfly it ships, as the owner asks from a device of theirs: Mayfly downloads
# it, runs it in Podman and has it write. A VM has no tailnet, so Mayfly is given a stand-in for Tailscale that says it is on one
# and serves nothing, and the owner's device is a script that reaches the page on the box itself.
model_runs() {
  local home=/var/home/mayfly/model-check container=mayfly.model-llama online held published refused
  online='{"BackendState":"Running","Self":{"DNSName":"pond.check.ts.net."},"CertDomains":["pond.check.ts.net"]}'
  mkdir --parents "$home" /etc/systemd/user/mayfly.service.d
  printf '%s\n' "$online" >"$home/status.json"
  printf '%s\n' '#!/bin/sh' "[ \"\$1\" != status ] || cat $home/status.json" >"$home/tailscale"
  cp "$CREDENTIALS_DIRECTORY/pond-model-check" "$home/model-check.mts"
  chmod 755 "$home" "$home/tailscale"
  chmod 644 "$home/model-check.mts" "$home/status.json"
  printf '[Service]\nEnvironment=PATH=%s:/usr/bin\n' "$home" >/etc/systemd/user/mayfly.service.d/check.conf
  for _ in $(seq 120); do
    as_mayfly systemctl --user is-active --quiet mayfly.service && break
    sleep 1
  done
  as_mayfly systemctl --user daemon-reload || failed "mayfly's units didn't reload"
  as_mayfly systemctl --user restart mayfly.service || failed "Mayfly didn't restart"
  if ! as_mayfly timeout 2400 node-24 "$home/model-check.mts" 2>&1 | while read -r line; do say "model: $line"; done; then
    model_said
    failed "the model didn't run"
  fi

  # The server that wrote that, as Mayfly keeps it: no root, nothing to write to, its memory limited, on loopback and nowhere else,
  # and for nobody without its key.
  held="$(as_mayfly podman inspect --format '{{.Config.User}} {{.HostConfig.ReadonlyRootfs}} {{.HostConfig.Memory}}' "$container")"
  [[ "$held" =~ ^65534:65534\ true\ [1-9][0-9]+$ ]] || failed "the model's server is held as '$held'"
  published="$(as_mayfly podman port "$container")"
  [[ "$published" == "8080/tcp -> 127.0.0.1:18080" ]] || failed "the model's server is published as '$published'"
  refused="$(curl --silent --max-time 30 --output /dev/null --write-out '%{http_code}' --header 'authorization: Bearer wrong' --header 'content-type: application/json' --data '{"messages":[{"role":"user","content":"hi"}]}' http://127.0.0.1:18080/v1/chat/completions)"
  [[ "$refused" == 401 ]] || failed "the model's server gave $refused to a wrong key, not 401"
  say "model: its server runs as $held bytes, on loopback alone, and refuses a wrong key"
  say "model: it uses $(as_mayfly podman stats --no-stream --format '{{.MemUsage}}' "$container"), of $(awk '/^MemTotal/ { print $2 }' /proc/meminfo) kB the Pond has"
  listeners
  say "model runs on the Pond"
}

# greenboot's verdict on this boot: its checks ran, and the boot counts as complete.
health_check() {
  for _ in $(seq 180); do
    systemctl is-active --quiet boot-complete.target && break
    systemctl is-failed --quiet greenboot-healthcheck.service && break
    sleep 1
  done
  if ! systemctl is-active --quiet boot-complete.target; then
    journalctl --boot --no-pager --unit greenboot-healthcheck.service | tail --lines 30
    failed "the health check didn't pass"
  fi
  say "health check passed"
}

# Every socket that listens beyond loopback, for the record. What can be reached is for vm/check.sh to find from outside.
listeners() {
  ss --no-header --listening --tcp --udp --numeric --processes | awk '$5 !~ /^(127\.|\[::1\])/ { print "POND-CHECK listens", $1, $5, $7 }' | sort --unique
}

# NetworkManager waits for the firewall's rules: when each was done starting, by the monotonic clock.
network_after_firewall() {
  local firewall network
  firewall="$(systemctl show --property ActiveEnterTimestampMonotonic --value pond-firewall.service)"
  network="$(systemctl show --property ExecMainStartTimestampMonotonic --value NetworkManager.service)"
  (( firewall > 0 && network >= firewall )) || failed "the network came up before the firewall filtered it"
  say "network up after the firewall"
}

# When the night's update next switches, as systemd says it: "Thu 2026-12-03 03:00:00 JST".
timer_time() { systemctl show --property=NextElapseUSecRealtime --value pond-update-apply.timer; }

# Waits for the Pond's time zone to be the one given ($1), and the night's update to switch at 03:00 in it ($2 is its name there).
timezone_is() {
  for _ in $(seq 60); do
    [[ "$(timedatectl show --property=Timezone --value)" == "$1" && "$(timer_time)" == *"03:00:00 $2" ]] && return
    sleep 1
  done
  failed "the time zone is $(timedatectl show --property=Timezone --value), not $1, and the update switches at '$(timer_time)', not 03:00 $2"
}

# How long a Pond signed out of Tailscale waits before it opens its page for the recovery code, in seconds, from now on: a drop-in
# in /etc, which a reboot keeps, and the watcher started again to read it.
recovery_after() {
  mkdir --parents /etc/systemd/system/pond-recovery-watch.service.d
  printf '[Service]\nEnvironment=POND_RECOVERY_AFTER_S=%s\n' "$1" >/etc/systemd/system/pond-recovery-watch.service.d/check.conf
  systemctl daemon-reload
  systemctl restart pond-recovery-watch.service
}

# The restic the image carries, as mayfly would run it: a repository made, a file backed up and restored whole. The repository is a
# folder, as Mayfly's own is a bucket: what is tried here is that the program runs on an enforcing Pond, as its user.
restic_works() {
  local repository=/var/home/mayfly/restic-check restored
  as_mayfly env RESTIC_PASSWORD=a-long-check-password restic --repo "$repository" init --quiet || failed "restic couldn't make a repository as mayfly"
  printf 'what is backed up' | runuser --user mayfly -- tee /var/home/mayfly/restic-file >/dev/null
  as_mayfly env RESTIC_PASSWORD=a-long-check-password restic --repo "$repository" backup --quiet /var/home/mayfly/restic-file || failed "restic couldn't back a file up as mayfly"
  as_mayfly env RESTIC_PASSWORD=a-long-check-password restic --repo "$repository" restore latest --target /var/home/mayfly/restic-back --quiet || failed "restic couldn't restore it as mayfly"
  restored="$(cat /var/home/mayfly/restic-back/var/home/mayfly/restic-file)"
  [[ "$restored" == "what is backed up" ]] || failed "restic restored '$restored'"
  rm -rf "$repository" /var/home/mayfly/restic-file /var/home/mayfly/restic-back
  say "restic backs a file up and restores it as mayfly: $(restic version | head --lines 1)"
}

# What the check's S3 server is doing, for when a backup to it goes wrong.
s3_said() { echo "S3 server $(as_mayfly podman ps --all --filter name=pond-check-s3 --format '{{.Status}}'): $(as_mayfly podman logs --tail 6 pond-check-s3 2>&1 | tr '\n' ' ' | cut --characters 1-500)"; }

# Where Mayfly backs up to, written where it keeps it, as its Settings would write it, with the storage's secret key as given.
backup_to_s3() {
  runuser --user mayfly -- node-24 --eval '
    const fs = require("node:fs");
    const [file, secretKey] = process.argv.slice(1);
    let secrets = { keys: {} };
    try { secrets = JSON.parse(fs.readFileSync(file, "utf8")); } catch {}
    secrets.backup = { endpoint: "http://127.0.0.1:7070", bucket: "pond-check", accessKey: "pondcheck", secretKey, password: "a-backup-password-for-checks" };
    fs.writeFileSync(file, JSON.stringify(secrets), { mode: 0o600 });
  ' /var/home/mayfly/.local/state/mayfly/secrets.json "$1" || failed "couldn't tell Mayfly where to back up to"
}

# Asks for a backup as the timer's unit does, and leaves in $backup_status how Mayfly says it ended. Two minutes is far longer than
# any backup here takes: one still going then is stuck.
back_up() {
  local data=/var/home/mayfly/.local/state/mayfly
  rm -f "$data/backup-status.json"
  systemctl start --no-block pond-backup.service || failed "pond-backup.service didn't start"
  for _ in $(seq 120); do
    [[ -s "$data/backup-status.json" ]] && break
    sleep 1
  done
  # On one line, however Mayfly lays its file out, to match against and to say in full.
  backup_status="$(node-24 --eval 'console.log(JSON.stringify(JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8"))))' "$data/backup-status.json" 2>/dev/null)"
  [[ -n "$backup_status" ]] || failed "$1: Mayfly wrote nothing in two minutes; unit $(systemctl is-active pond-backup.service); $(s3_said); restic: $(pgrep --list-full restic | head --lines 2 | cut --characters 1-160)"
  for _ in $(seq 60); do
    [[ "$(systemctl is-active pond-backup.service)" != activating ]] && break
    sleep 1
  done
}

# The night's backup, end to end: the Mayfly the Pond ships backs it up with restic to an S3 server, run here as a container of
# mayfly's, when the timer's unit asks, and what it kept is restored and read. The first backup finds no bucket and makes it and the
# repository, the second finds both there, and one with a key the storage refuses ends at once and says so.
backups_work() {
  local s3='ghcr.io/versity/versitygw@sha256:8319a530d08d537426e2f855bae5280709795dc73a3f0c347973ef915d6343c5'
  local data=/var/home/mayfly/.local/state/mayfly back=/var/home/mayfly/backup-back staged
  local -a unlock=(RESTIC_PASSWORD=a-backup-password-for-checks AWS_ACCESS_KEY_ID=pondcheck AWS_SECRET_ACCESS_KEY=pondchecksecret123)
  as_mayfly podman run --detach --name pond-check-s3 --publish 127.0.0.1:7070:7070 --volume pond-check-s3:/data "$s3" \
    --access pondcheck --secret pondchecksecret123 posix /data >/dev/null || failed "the S3 server didn't start"
  for _ in $(seq 60); do
    [[ "$(curl --silent --max-time 2 --output /dev/null --write-out '%{http_code}' http://127.0.0.1:7070/)" != 000 ]] && break
    sleep 1
  done
  [[ "$(curl --silent --max-time 2 --output /dev/null --write-out '%{http_code}' http://127.0.0.1:7070/)" != 000 ]] || failed "the S3 server never answered: $(s3_said)"
  say "the S3 server answers"
  backup_to_s3 pondchecksecret123
  back_up "the first backup, to a bucket that isn't there yet"
  [[ "$backup_status" == *'"problem":null'* ]] || failed "the first backup didn't finish: $backup_status"
  back_up "the second backup, to the repository the first made"
  [[ "$backup_status" == *'"problem":null'* ]] || failed "the second backup didn't finish: $backup_status"
  say "backups: Mayfly made the bucket and the repository, then backed up to them again"
  as_mayfly env "${unlock[@]}" restic --repo s3:http://127.0.0.1:7070/pond-check restore latest --target "$back" --quiet || failed "the backup couldn't be restored"
  staged="$back$data/backup-staging"
  [[ -s "$staged/secrets.json" && -d "$staged/records" ]] || failed "the backup holds neither the secrets nor the records: $(find "$back" -maxdepth 8 | head -20 | tr '\n' ' ')"
  if grep --quiet --recursive pondchecksecret123 "$staged"; then failed "the backup holds what unlocks it"; fi
  [[ ! -e "$data/backup-staging" ]] || failed "Mayfly left what it staged behind"
  say "backups: Mayfly backed the Pond up to S3 when the timer's unit asked, and it restores, without what unlocks it"
  backup_to_s3 a-key-the-storage-refuses
  back_up "a backup with a key the storage refuses"
  [[ "$backup_status" == *'"problem":"Fatal'* ]] || failed "a backup with a refused key didn't say why it failed: $backup_status"
  [[ "$backup_status" != *a-key-the-storage-refuses* ]] || failed "what Mayfly says of a failed backup holds the key"
  say "a refused key ends the backup at once: $backup_status"
  systemctl reset-failed pond-backup.service 2>/dev/null
  as_mayfly podman rm --force --time 5 pond-check-s3 >/dev/null
  as_mayfly podman volume rm pond-check-s3 >/dev/null
  rm -rf "$back"
  runuser --user mayfly -- node-24 --eval '
    const fs = require("node:fs");
    const { backup, ...rest } = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
    fs.writeFileSync(process.argv[1], JSON.stringify(rest), { mode: 0o600 });
  ' "$data/secrets.json"
  rm -f "$data/backup-status.json"
}

# What the update asks of Mayfly before it reboots: the state kept as it is, for an older Mayfly to put back after a rollback. Asked
# on Mayfly's socket as the update does, and found in Mayfly's own folder, written by Mayfly, with its version.
save_state_works() {
  local socket answer file owned
  socket="/run/user/$(id --user mayfly)/mayfly/control.sock"
  answer="$(curl --silent --max-time 30 --request POST --unix-socket "$socket" http://pond/save-state)"
  [[ "$answer" == *'"saved":true'* ]] || failed "Mayfly didn't keep its state when asked: ${answer:-nothing}"
  file="$(find /var/home/mayfly/.local/state/mayfly -name 'state.json.before-update' 2>/dev/null | head --lines 1)"
  [[ -n "$file" ]] || failed "no copy of the state is kept after Mayfly said it kept one"
  owned="$(stat --format '%U %a' "$file")"
  [[ "$owned" == "mayfly 600" ]] || failed "the copy is owned and moded '$owned', not mayfly's own and private"
  [[ "$(node-24 --eval 'console.log(JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8")).version)' "$file")" == 1 ]] || failed "the copy doesn't say which version of Mayfly wrote it"
  say "state kept before an update: $file"
}

# What the update does with the images the next Mayfly pins, tried with a list of its own in place of a staged image's: a real
# image, Dex's, is pulled as mayfly and is there after; a list with anything else in it pulls nothing and fails nothing.
prepull_works() {
  local dex="ghcr.io/dexidp/dex:v2.46.1@sha256:65b72ca0f4b0bf6d4ada84ec21da8851782563404ac7b8f926923d27ceced9ab" pulled
  printf '["%s"]\n' "$dex" >/run/pond-prepull-list.json
  pulled="$(POND_PREPULL_LIST=/run/pond-prepull-list.json timeout 900 node-24 /usr/lib/pond/prepull.mts 2>&1)" || failed "the pre-pull failed: ${pulled: -300}"
  as_mayfly podman image exists "$dex" || failed "the image the list names isn't there for mayfly after the pre-pull: ${pulled: -300}"
  say "pre-pull: $(tail --lines 1 <<<"$pulled")"
  printf '["%s", "--root=/tmp/x/y@sha256:%s"]\n' "$dex" "$(printf 'a%.0s' $(seq 64))" >/run/pond-prepull-list.json
  pulled="$(POND_PREPULL_LIST=/run/pond-prepull-list.json node-24 /usr/lib/pond/prepull.mts 2>&1)" || failed "a bad list failed the pre-pull, which must fail nothing"
  [[ "$pulled" == *"isn't an image pinned by digest"* ]] || failed "a list with a bad entry wasn't refused: ${pulled: -300}"
  say "pre-pull refuses a list with an entry that is no pinned image"
}

# The Pond's update, as its timer does it: download the image its channel names, and don't switch to it. Then an image from
# anywhere else, which the container policy refuses before it fetches a layer.
updates_work() {
  local downloaded refused staged
  downloaded="$(timeout 900 bootc upgrade --download-only 2>&1)" || failed "bootc couldn't download the signed image its channel names: ${downloaded: -400}"
  say "update downloaded, signed with the Pond's key: $(tail --lines 1 <<<"$downloaded")"
  # Whether a file of the staged image can be read before the reboot, which pulling the images its Mayfly pins needs: the commit
  # bootc says is staged, then a file of it, from the repository bootc keeps it in.
  staged="$(bootc status --format=json | node-24 --eval 'let t = ""; process.stdin.on("data", (c) => (t += c)).on("end", () => console.log(JSON.parse(t).status?.staged?.ostree?.checksum ?? ""))')"
  say "staged commit ${staged:-none}"
  ostree --repo=/sysroot/ostree/repo cat "$staged" /usr/lib/pond/setup.mts 2>&1 | head --lines 2 | sed 's/^/POND-CHECK staged file: /'
  ostree --repo=/sysroot/ostree/repo ls "$staged" /usr/lib/mayfly 2>&1 | head --lines 4 | sed 's/^/POND-CHECK staged folder: /'
  # Nothing is switched to or kept: a download-only image isn't applied on reboot.
  if refused="$(timeout 300 podman pull quay.io/fedora/fedora-bootc:45 2>&1)"; then
    failed "the container policy took an image from another registry"
  fi
  [[ "$refused" == *rejected* ]] || failed "the container policy didn't refuse an image from another registry: ${refused: -300}"
  say "images from other registries are refused"
  say "updates checked"
}

mkdir --parents "$STATE"
health_check
network_after_firewall

if [[ ! -e "$STATE/rebooted" ]]; then
  say "mayfly answers $(curl --silent --max-time 2 --unix-socket "/run/user/$(id --user mayfly)/mayfly/control.sock" http://pond/healthz)"
  operator="$(tailscale debug prefs | grep --only-matching --perl-regexp '"OperatorUser":\s*"\K[^"]*')"
  [[ "$operator" == mayfly ]] || failed "Tailscale's operator is ${operator:-nobody}, not mayfly"
  say "tailscale operator $operator"
  say "selinux $(getenforce)"
  say "ssh server $(systemctl is-enabled sshd.service 2>&1)"
  for timer in pond-update-download.timer pond-update-apply.timer; do
    systemctl is-active --quiet "$timer" || failed "$timer isn't waiting"
  done
  say "updates download by day and switch at $(systemctl show --property TimersCalendar --value pond-update-apply.timer | grep --only-matching '[0-9][0-9]:[0-9][0-9]' | head -1)"
  as_mayfly podman kube play - <<'EOF' || failed "the pod didn't start"
apiVersion: v1
kind: Pod
metadata:
  name: pond-check
spec:
  containers:
    - name: pause
      image: registry.k8s.io/pause:3.10@sha256:ee6521f290b2168b6e0935a181d4cff9be1ac3f505666ef0e3c98fae8199917a
EOF
  [[ "$(pod_state)" == running ]] || failed "the pod isn't running"
  say "pod started"
  # What a Pond's updates need, which nothing else here has tried: bootc takes the image its channel names, signed with the key
  # the Pond carries, and the policy refuses every other registry's image. bootc won't update at all from a system whose policy
  # accepts anything by default, so this fails if the default ever does again.
  updates_work
  prepull_works
  save_state_works
  restic_works
  backups_work
  # What a VM shows on its screen, for vm/check.sh to set the Pond up with from outside: once the setup page answers, the code,
  # at pond.local and at the box's own address on the home network, which vm/appliance.sh can't read off the screen's picture.
  code="$(cat /var/lib/pond/setup-code)"
  address="$(ip -4 -o address show scope global | awk '$2 !~ /^tailscale/ { sub("/.*", "", $4); print $4; exit }')"
  say "setup code $code"
  for _ in $(seq 60); do
    grep --quiet --fixed-strings "http://pond.local/#$code" /etc/issue.d/pond.issue 2>/dev/null && break
    sleep 1
  done
  grep --quiet --fixed-strings "http://pond.local/#$code" /etc/issue.d/pond.issue || failed "The screen doesn't show where to set the Pond up"
  grep --quiet --fixed-strings "http://$address/#$code" /etc/issue.d/pond.issue || failed "The screen doesn't show the setup page at $address"
  say "screen shows the setup page at pond.local and $address"
  listeners
  say "ready before setup"
  # A Pond signed out of Tailscale after setup opens its page again for the recovery code, and this one is: no tailnet is joined
  # here. So that nothing opens while vm/check.sh looks at what a Pond does once setup is done, the wait before it opens is a day,
  # in /etc, which this boot and the next keep. The recovery step below makes it seconds, then a day again.
  recovery_after 86400
  word scanned
  # The zone the phone gave, applied by root from the setup page's folder, with the night's update switching at 03:00 there, and
  # the one it couldn't take left alone.
  timezone_is Asia/Tokyo JST
  say "timezone $(timedatectl show --property=Timezone --value), updates switch at $(timer_time)"
  # What the setup page's sandbox could write if it were fooled, or something else in it were: root takes none of it, and the
  # zone stays.
  for bad in 'Mars/Base' '../../etc/passwd' '/etc/shadow' "$(printf 'x%.0s' $(seq 200))"; do
    printf '%s\n' "$bad" >/run/pond-setup/timezone
    systemctl start pond-timezone.service
    [[ "$(timedatectl show --property=Timezone --value)" == Asia/Tokyo ]] || failed "the Pond took '${bad:0:20}' for a time zone"
  done
  [[ "$(cat /var/lib/pond/timezone)" == Asia/Tokyo ]] || failed "the Pond's kept time zone changed to $(cat /var/lib/pond/timezone)"
  say "timezone kept against names that aren't zones"
  touch /var/lib/pond/setup-done
  systemctl stop pond-setup.service
  listeners
  say "setup marked done"
  word recover
  # The page opens for the recovery code: its flag, the unit, and the screen's words, which the Pond reads off Tailscale's state.
  recovery_after 5
  for _ in $(seq 120); do
    [[ -e /run/pond/recovery ]] && systemctl is-active --quiet pond-recovery.service && break
    sleep 1
  done
  systemctl is-active --quiet pond-recovery.service || failed "a Pond signed out of Tailscale didn't open its page for the recovery code"
  for _ in $(seq 60); do
    grep --quiet --fixed-strings "Bring this Pond back to your tailnet" /etc/issue.d/pond.issue 2>/dev/null && break
    sleep 1
  done
  grep --quiet --fixed-strings "Bring this Pond back to your tailnet" /etc/issue.d/pond.issue || failed "The screen doesn't say how to bring the Pond back"
  say "recovery page open, and the screen says so"
  backup_light_works
  listeners
  word recovered
  # And closes again, as when the box is back on a tailnet: the same rule with a day to wait.
  recovery_after 86400
  for _ in $(seq 60); do
    [[ ! -e /run/pond/recovery ]] && ! systemctl is-active --quiet pond-recovery.service && break
    sleep 1
  done
  if [[ -e /run/pond/recovery ]] || systemctl is-active --quiet pond-recovery.service; then failed "the recovery page stayed open"; fi
  say "recovery page closed"
  listeners
  shell_check
  word checked
  touch "$STATE/rebooted"
  say "rebooting"
  systemctl reboot
elif [[ ! -e "$STATE/model-next" ]]; then
  # Podman brings the pod back with mayfly's session, which may come up after this starts.
  for _ in $(seq 120); do
    [[ "$(pod_state)" == running ]] && break
    sleep 1
  done
  [[ "$(pod_state)" == running ]] || failed "the pod didn't come back after the reboot"
  say "pod back after the reboot"
  systemctl is-active --quiet pond-setup.service && failed "the setup page runs after setup"
  systemctl is-active --quiet avahi-daemon.service && failed "pond.local is announced after setup"
  # Kept in /var, and put back at boot even if a rollback took /etc back.
  timezone_is Asia/Tokyo JST
  say "timezone after the reboot $(timedatectl show --property=Timezone --value), updates switch at $(timer_time)"
  systemctl is-active --quiet pond-shell.service && failed "the shell runs after a reboot, with no key given"
  say "shell after the reboot $(systemctl is-active pond-shell.service)"
  say "setup page $(systemctl is-active pond-setup.service)"
  say "mdns $(systemctl is-active avahi-daemon.service)"
  listeners
  touch "$STATE/model-next"
  sync
  say "ready after the reboot"
else
  model_runs
fi
