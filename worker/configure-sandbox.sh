#!/usr/bin/env bash
set -euo pipefail
# Install the supported sandbox prerequisite. Keep AppArmor restrictions and
# Codex workspace-write isolation enabled; never grant unrestricted execution.
if [ "$(id -u)" -ne 0 ]; then
  echo 'Sandbox setup needs the VM administrator.' >&2
  exit 1
fi
export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y bubblewrap apparmor-profiles apparmor-utils
profile=/etc/apparmor.d/bwrap-userns-restrict
extra=/usr/share/apparmor/extra-profiles/bwrap-userns-restrict
if [ -f /sys/module/apparmor/parameters/enabled ] && grep -q '^Y' /sys/module/apparmor/parameters/enabled; then
  if [ ! -f "$profile" ] && [ -f "$extra" ]; then
    install -m 0644 "$extra" "$profile"
  fi
  if [ -f "$profile" ]; then
    apparmor_parser -r "$profile"
  elif [ "$(cat /proc/sys/kernel/apparmor_restrict_unprivileged_userns 2>/dev/null || true)" = 1 ]; then
    echo 'Distribution Bubblewrap AppArmor profile is unavailable; restrictions remain enabled.' >&2
    exit 1
  fi
fi
runuser -u planner -- /usr/bin/bwrap --ro-bind / / --unshare-user --unshare-net -- /bin/true
echo 'Bubblewrap user/network namespace probe passed as the planner service user.'
