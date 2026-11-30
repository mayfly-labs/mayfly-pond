#!/bin/bash
# What an update can break, not the apps: Tailscale runs, Mayfly answers, and Podman works for mayfly.
# greenboot rolls the box back to the image before when this fails after an update.
set -euo pipefail

systemctl is-active --quiet tailscaled.service

# Mayfly starts with its user's session, which can come up after this check starts. It answers on a socket only mayfly and
# root can reach.
healthy() {
  curl --fail --silent --max-time 2 --output /dev/null --unix-socket "/run/user/$(id --user mayfly)/mayfly/control.sock" http://pond/healthz
}
for _ in $(seq 60); do
  healthy && break
  sleep 1
done
healthy

runuser --user mayfly -- env --ignore-environment PATH=/usr/bin HOME=/var/home/mayfly XDG_RUNTIME_DIR="/run/user/$(id --user mayfly)" podman info >/dev/null
