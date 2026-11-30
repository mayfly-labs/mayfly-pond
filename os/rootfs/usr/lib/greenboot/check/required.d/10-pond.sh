#!/bin/bash
# What an update can break, not the apps: Tailscale runs, Mayfly answers, and Podman works for mayfly.
# greenboot rolls the box back to the image before when this fails after an update, and reboots a new box to try again.
set -euo pipefail

# greenboot runs this early, beside the services it checks, and a slow box can take minutes to start them: a VM on a
# laptop runs several times slower than CI's. So each gets a few minutes before it counts as broken.
readonly PATIENCE_S=300

# Runs a check until it passes, or until there's been patience enough.
within_patience() {
  for _ in $(seq "$PATIENCE_S"); do
    "$@" && return
    sleep 1
  done
  "$@"
}

within_patience systemctl is-active --quiet tailscaled.service

# Mayfly starts with its user's session. It answers on a socket only mayfly and root can reach.
mayfly_answers() {
  curl --fail --silent --max-time 2 --output /dev/null --unix-socket "/run/user/$(id --user mayfly)/mayfly/control.sock" http://pond/healthz
}
within_patience mayfly_answers

runuser --user mayfly -- env --ignore-environment PATH=/usr/bin HOME=/var/home/mayfly XDG_RUNTIME_DIR="/run/user/$(id --user mayfly)" podman info >/dev/null
