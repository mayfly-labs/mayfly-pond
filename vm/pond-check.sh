#!/bin/bash
# Runs inside the Pond at each boot of vm/check.sh, which hands it over as a systemd credential, and says what it finds
# on the console, where vm/check.sh reads it. Each boot is one step, kept track of in /var:
#   1. the health check passes, then a pod starts and the box reboots;
#   2. the pod is back, and the box waits while its network is looked at from outside;
#   3. setup is marked done, as the setup page will do, and the box waits again;
#   4. the box boots with setup done, and waits a last time.
set -uo pipefail

readonly STATE=/var/lib/pond-check

say() { echo "POND-CHECK $*"; }

failed() {
  say "FAILED $*"
  exit 1
}

as_mayfly() {
  runuser --user mayfly -- env --ignore-environment PATH=/usr/bin HOME=/var/home/mayfly XDG_RUNTIME_DIR="/run/user/$(id --user mayfly)" "$@"
}

pod_state() { as_mayfly podman ps --filter name=pond-check-pause --format '{{.State}}'; }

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

mkdir --parents "$STATE"
health_check
network_after_firewall

if [[ ! -e "$STATE/pod" ]]; then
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
  touch "$STATE/pod"
  say "pod started, rebooting"
  systemctl reboot
elif [[ ! -e "$STATE/open" ]]; then
  # Podman brings the pod back with mayfly's session, which may come up after this starts.
  for _ in $(seq 120); do
    [[ "$(pod_state)" == running ]] && break
    sleep 1
  done
  [[ "$(pod_state)" == running ]] || failed "the pod didn't come back after the reboot"
  say "pod back after the reboot"
  # What a VM shows on its screen, for vm/check.sh to set the Pond up with from outside.
  say "setup code $(cat /var/lib/pond/setup-code)"
  grep --quiet --fixed-strings "http://pond.local/#$(cat /var/lib/pond/setup-code)" /etc/issue.d/pond.issue || failed "The screen doesn't show where to set the Pond up"
  listeners
  touch "$STATE/open"
  say "ready before setup"
elif [[ ! -e "$STATE/closed" ]]; then
  touch /var/lib/pond/setup-done
  systemctl stop pond-setup.service
  listeners
  touch "$STATE/closed"
  say "setup marked done"
else
  systemctl is-active --quiet pond-setup.service && failed "the setup page runs after setup"
  systemctl is-active --quiet avahi-daemon.service && failed "pond.local is announced after setup"
  say "setup page $(systemctl is-active pond-setup.service)"
  say "mdns $(systemctl is-active avahi-daemon.service)"
  listeners
  say "ready after setup"
fi
