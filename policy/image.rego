# What the Pond's image may be. The input is the "facts" policy/image-facts.ts collects: the image's config and size,
# every file with its mode, owner and link target, the packages it adds to its base and takes from it, the files that
# hold capabilities, and the text of the files that decide how the box behaves.
#
# The lists here are exact. A new base image or a new package that turns a unit on, adds a setuid file or brings
# another package along fails the check until someone has read the change and written it down here.
package image

max_size_mb := 2400

# What the Pond adds to Fedora bootc: a firewall, automatic rollback, Node for Mayfly, Tailscale, restic, which backs it up, and
# qrencode, which draws the setup link as a QR code on the screen, with what they need. gpg-pubkey is the Fedora key dnf checked them against.
added_packages := {
	"firewalld", "firewalld-filesystem", "python3-dbus", "python3-firewall", "python3-gobject-base", "python3-nftables",
	"greenboot",
	"nodejs24", "nodejs24-bin", "nodejs24-libs",
	"qrencode", "qrencode-libs", "libpng",
	"restic",
	"tailscale",
	"gpg-pubkey",
}

# Nothing: the SSH server stays, off, for the owner's shell.
removed_packages := set()

# The Pond's own choices among the units that start with the system or with a user's session.
enabled_by_the_pond := {
	"system/greenboot-success.target.requires/greenboot-healthcheck.service",
	"system/multi-user.target.wants/firewalld.service",
	"system/multi-user.target.wants/greenboot-healthcheck.service",
	"system/multi-user.target.wants/pond-control.path",
	"system/multi-user.target.wants/pond-recovery-watch.service",
	"system/multi-user.target.wants/pond-screen.service",
	"system/multi-user.target.wants/pond-setup.service",
	"system/multi-user.target.wants/pond-shell.service",
	"system/multi-user.target.wants/pond-tailscale.service",
	"system/multi-user.target.wants/pond-timezone.path",
	"system/multi-user.target.wants/pond-timezone.service",
	"system/multi-user.target.wants/tailscaled.service",
	"system/timers.target.wants/pond-backup.timer",
	"system/timers.target.wants/pond-update-apply.timer",
	"system/timers.target.wants/pond-update-download.timer",
	"system/ostree-finalize-staged.service.requires/greenboot-set-rollback-trigger.service",
	"user/default.target.wants/mayfly.service",
	"user/default.target.wants/podman-restart.service",
}

# Fedora bootc's choices, which the Pond keeps. It turns off three more: the SSH server, the timer that updates and
# reboots on its own, and the timer that tells Fedora's mirrors each week that this system exists.
enabled_by_fedora := {
	"system/basic.target.wants/rpmdb-rebuild.service",
	"system/cryptsetup.target.wants/clevis-luks-askpass.path",
	"system/factory-reset.target.wants/systemd-tpm2-clear.service",
	"system/getty.target.wants/kmsconvt@tty1.service",
	"system/graphical.target.wants/udisks2.service",
	"system/local-fs.target.wants/ostree-remount.service",
	"system/multi-user.target.wants/NetworkManager.service",
	"system/multi-user.target.wants/authselect-apply-changes.service",
	"system/multi-user.target.wants/bootloader-update.service",
	"system/multi-user.target.wants/chronyd.service",
	"system/multi-user.target.wants/irqbalance.service",
	"system/multi-user.target.wants/lvm-devices-import.path",
	"system/multi-user.target.wants/lvm-devices-import.service",
	"system/multi-user.target.wants/mdmonitor.service",
	"system/multi-user.target.wants/nfs-client.target",
	"system/multi-user.target.wants/remote-cryptsetup.target",
	"system/multi-user.target.wants/remote-fs.target",
	"system/multi-user.target.wants/remote-integritysetup.target",
	"system/multi-user.target.wants/remote-veritysetup.target",
	"system/multi-user.target.wants/sssd.service",
	"system/multi-user.target.wants/systemd-homed.service",
	"system/multi-user.target.wants/systemd-oomd.service",
	"system/network-online.target.wants/NetworkManager-wait-online.service",
	"system/remote-fs.target.wants/nfs-client.target",
	"system/sockets.target.wants/dbus.socket",
	"system/sockets.target.wants/dm-event.socket",
	"system/sockets.target.wants/systemd-journalctl-metrics.socket",
	"system/sockets.target.wants/systemd-journald-audit.socket",
	"system/sockets.target.wants/systemd-oomd.socket",
	"system/sockets.target.wants/systemd-report-basic.socket",
	"system/sockets.target.wants/systemd-report-cgroup.socket",
	"system/sockets.target.wants/systemd-report-files.socket",
	"system/sockets.target.wants/systemd-report-sign-plain.socket",
	"system/sockets.target.wants/systemd-report-sign-tpm2.socket",
	"system/sockets.target.wants/systemd-report-sign-tsm.socket",
	"system/sockets.target.wants/systemd-report.socket",
	"system/sockets.target.wants/systemd-resolved-monitor.socket",
	"system/sockets.target.wants/systemd-resolved-varlink.socket",
	"system/sockets.target.wants/systemd-sysupdate-notify-bootctl.socket",
	"system/sockets.target.wants/systemd-sysupdate-notify-pcrlock.socket",
	"system/sockets.target.wants/systemd-sysupdate-notify-sysext.socket",
	"system/sockets.target.wants/systemd-userdbd.socket",
	"system/sysinit.target.wants/fips-crypto-policy-overlay.service",
	"system/sysinit.target.wants/lvm2-lvmpolld.socket",
	"system/sysinit.target.wants/lvm2-monitor.service",
	"system/sysinit.target.wants/selinux-autorelabel-mark.service",
	"system/sysinit.target.wants/systemd-boot-clear-sysfail.service",
	"system/sysinit.target.wants/systemd-confext.service",
	"system/sysinit.target.wants/systemd-network-generator.service",
	"system/sysinit.target.wants/systemd-pstore.service",
	"system/sysinit.target.wants/systemd-resolved.service",
	"system/sysinit.target.wants/systemd-sysext.service",
	"system/systemd-homed.service.wants/systemd-homed-activate.service",
	"system/systemd-journald.service.wants/systemd-journald-audit.socket",
	"system/timers.target.wants/fstrim.timer",
	"system/timers.target.wants/logrotate.timer",
	"system/timers.target.wants/raid-check.timer",
	"user/basic.target.wants/systemd-tmpfiles-setup.service",
	"user/sockets.target.wants/dbus.socket",
	"user/timers.target.wants/systemd-tmpfiles-clean.timer",
}

# What packages turn on of themselves, by links under usr/lib/systemd, which no systemctl command made and the lists above
# don't see. All are Fedora's, its initrd's included: a package that brings another fails until someone has read it.
turned_on_by_packages := {
	"system/factory-reset.target.wants/systemd-factory-reset-request.service",
	"system/factory-reset.target.wants/systemd-pcrphase-factory-reset.service",
	"system/initrd-root-device.target.wants/remote-cryptsetup.target",
	"system/initrd-root-device.target.wants/remote-integritysetup.target",
	"system/initrd-root-device.target.wants/remote-veritysetup.target",
	"system/initrd-root-fs.target.wants/systemd-repart.service",
	"system/initrd.target.wants/dracut-cmdline.service",
	"system/initrd.target.wants/dracut-initqueue.service",
	"system/initrd.target.wants/dracut-mount.service",
	"system/initrd.target.wants/dracut-pre-mount.service",
	"system/initrd.target.wants/dracut-pre-pivot.service",
	"system/initrd.target.wants/dracut-pre-trigger.service",
	"system/initrd.target.wants/dracut-pre-udev.service",
	"system/initrd.target.wants/systemd-battery-check.service",
	"system/initrd.target.wants/systemd-bsod.service",
	"system/initrd.target.wants/systemd-confext-initrd.service",
	"system/initrd.target.wants/systemd-cryptenroll-firstboot.service",
	"system/initrd.target.wants/systemd-pcrphase-initrd.service",
	"system/initrd.target.wants/systemd-sysext-initrd.service",
	"system/local-fs.target.wants/bootc-generic-growpart.service",
	"system/local-fs.target.wants/tmp.mount",
	"system/multi-user.target.wants/getty.target",
	"system/multi-user.target.wants/rpm-ostree-fix-shadow-mode.service",
	"system/multi-user.target.wants/systemd-ask-password-wall.path",
	"system/multi-user.target.wants/systemd-logind.service",
	"system/multi-user.target.wants/systemd-user-sessions.service",
	"system/sockets.target.wants/systemd-ask-password.socket",
	"system/sockets.target.wants/systemd-bootctl.socket",
	"system/sockets.target.wants/systemd-coredump.socket",
	"system/sockets.target.wants/systemd-creds.socket",
	"system/sockets.target.wants/systemd-cryptenroll.socket",
	"system/sockets.target.wants/systemd-factory-reset.socket",
	"system/sockets.target.wants/systemd-hostnamed.socket",
	"system/sockets.target.wants/systemd-journalctl.socket",
	"system/sockets.target.wants/systemd-journald-dev-log.socket",
	"system/sockets.target.wants/systemd-journald.socket",
	"system/sockets.target.wants/systemd-logind-varlink.socket",
	"system/sockets.target.wants/systemd-mute-console.socket",
	"system/sockets.target.wants/systemd-pcrextend.socket",
	"system/sockets.target.wants/systemd-pcrlock.socket",
	"system/sockets.target.wants/systemd-repart.socket",
	"system/sockets.target.wants/systemd-storage-block.socket",
	"system/sockets.target.wants/systemd-storage-fs.socket",
	"system/sockets.target.wants/systemd-sysext.socket",
	"system/sockets.target.wants/systemd-sysinstall.socket",
	"system/sockets.target.wants/systemd-sysupdate.socket",
	"system/sockets.target.wants/systemd-udevd-kernel.socket",
	"system/sockets.target.wants/systemd-udevd-varlink.socket",
	"system/storage-target-mode.target.wants/systemd-pcrphase-storage-target-mode.service",
	"system/sysinit.target.wants/atomic-update-ca-trust.service",
	"system/sysinit.target.wants/clonesetup.target",
	"system/sysinit.target.wants/cryptsetup.target",
	"system/sysinit.target.wants/dev-hugepages.mount",
	"system/sysinit.target.wants/dev-mqueue.mount",
	"system/sysinit.target.wants/dracut-shutdown.service",
	"system/sysinit.target.wants/imports.target",
	"system/sysinit.target.wants/integritysetup.target",
	"system/sysinit.target.wants/kmod-static-nodes.service",
	"system/sysinit.target.wants/ldconfig.service",
	"system/sysinit.target.wants/proc-sys-fs-binfmt_misc.automount",
	"system/sysinit.target.wants/sys-fs-fuse-connections.mount",
	"system/sysinit.target.wants/sys-kernel-config.mount",
	"system/sysinit.target.wants/sys-kernel-debug.mount",
	"system/sysinit.target.wants/sys-kernel-tracing.mount",
	"system/sysinit.target.wants/systemd-ask-password-console.path",
	"system/sysinit.target.wants/systemd-binfmt.service",
	"system/sysinit.target.wants/systemd-boot-random-seed.service",
	"system/sysinit.target.wants/systemd-hibernate-clear.service",
	"system/sysinit.target.wants/systemd-hwdb-update.service",
	"system/sysinit.target.wants/systemd-journal-catalog-update.service",
	"system/sysinit.target.wants/systemd-journal-flush.service",
	"system/sysinit.target.wants/systemd-journald.service",
	"system/sysinit.target.wants/systemd-machine-id-commit.service",
	"system/sysinit.target.wants/systemd-modules-load.service",
	"system/sysinit.target.wants/systemd-pcrmachine.service",
	"system/sysinit.target.wants/systemd-pcrnvdone.service",
	"system/sysinit.target.wants/systemd-pcrosseparator.service",
	"system/sysinit.target.wants/systemd-pcrphase-sysinit.service",
	"system/sysinit.target.wants/systemd-pcrphase.service",
	"system/sysinit.target.wants/systemd-pcrproduct.service",
	"system/sysinit.target.wants/systemd-random-seed.service",
	"system/sysinit.target.wants/systemd-repart.service",
	"system/sysinit.target.wants/systemd-sysctl.service",
	"system/sysinit.target.wants/systemd-sysusers.service",
	"system/sysinit.target.wants/systemd-tmpfiles-setup-dev-early.service",
	"system/sysinit.target.wants/systemd-tmpfiles-setup-dev.service",
	"system/sysinit.target.wants/systemd-tmpfiles-setup.service",
	"system/sysinit.target.wants/systemd-tpm2-setup-early.service",
	"system/sysinit.target.wants/systemd-tpm2-setup.service",
	"system/sysinit.target.wants/systemd-udev-trigger.service",
	"system/sysinit.target.wants/systemd-udevd.service",
	"system/sysinit.target.wants/systemd-update-done.service",
	"system/sysinit.target.wants/systemd-update-utmp.service",
	"system/sysinit.target.wants/veritysetup.target",
	"system/system-install.target.wants/systemd-sysinstall.service",
	"system/system-update-pre.target.wants/systemd-coredump.socket",
	"system/system-update.target.wants/dnf5-offline-transaction.service",
	"system/timers.target.wants/systemd-tmpfiles-clean.timer",
	"user/sockets.target.wants/systemd-ask-password.socket",
	"user/sockets.target.wants/systemd-journalctl.socket",
	"user/sockets.target.wants/systemd-storage-fs.socket",
}

masked_units := {"system/bootc-fetch-apply-updates.timer"}

# Other names units answer to, such as the ones D-Bus starts them by. All are Fedora's but the firewall's.
unit_aliases := {
	"system/autovt@.service": "/usr/lib/systemd/system/kmsconvt@.service",
	"system/ctrl-alt-del.target": "/usr/lib/systemd/system/reboot.target",
	"system/dbus-org.fedoraproject.FirewallD1.service": "/usr/lib/systemd/system/firewalld.service",
	"system/dbus-org.freedesktop.home1.service": "/usr/lib/systemd/system/systemd-homed.service",
	"system/dbus-org.freedesktop.nm-dispatcher.service": "/usr/lib/systemd/system/NetworkManager-dispatcher.service",
	"system/dbus-org.freedesktop.oom1.service": "/usr/lib/systemd/system/systemd-oomd.service",
	"system/dbus-org.freedesktop.resolve1.service": "/usr/lib/systemd/system/systemd-resolved.service",
	"system/dbus.service": "/usr/lib/systemd/system/dbus-broker.service",
	"user/dbus.service": "/usr/lib/systemd/user/dbus-broker.service",
}

# Every file that runs as its owner or group whoever starts it. All are Fedora's.
setid_files := {
	"usr/bin/chage", "usr/bin/chfn", "usr/bin/chsh", "usr/bin/fusermount3", "usr/bin/gpasswd", "usr/bin/grub2-set-bootflag",
	"usr/bin/mount", "usr/bin/mount.nfs", "usr/bin/newgrp", "usr/bin/pam_timestamp_check", "usr/bin/passwd", "usr/bin/pkexec",
	"usr/bin/su", "usr/bin/sudo", "usr/bin/umount", "usr/bin/unix_chkpwd", "usr/lib/polkit-1/polkit-agent-helper-1",
}

# Every file that holds Linux capabilities. All are Fedora's, and rootless Podman needs newuidmap and newgidmap.
capabilities := {
	"/usr/bin/arping cap_net_raw=p",
	"/usr/bin/clockdiff cap_net_raw=p",
	"/usr/bin/newgidmap cap_setgid=ep",
	"/usr/bin/newuidmap cap_setuid=ep",
	"/usr/libexec/sssd/krb5_child cap_dac_read_search,cap_setgid,cap_setuid=p",
	"/usr/libexec/sssd/ldap_child cap_dac_read_search=p",
	"/usr/libexec/sssd/selinux_child cap_setgid,cap_setuid=p",
	"/usr/libexec/sssd/sssd_pam cap_dac_read_search=p",
}

# Ways into the box other than its page and the owner's shell, package managers and compilers that have no work on it, and
# the container engines the Pond doesn't use: Podman only. sshd is the owner's shell, off until they turn it on.
forbidden_programs := `^usr/(local/)?(s?bin|libexec)/(.*/)?(dropbear|telnetd|in\.telnetd|rshd|rlogind|vncserver|x11vnc|xrdp|cockpit-ws|npm|npx|corepack|yarn|pnpm|pip3?|gcc|cc|g\+\+|make|docker|dockerd|containerd|kubelet|kubectl|kubeadm|k3s|crio)$`

required_labels := {
	"org.opencontainers.image.title",
	"org.opencontainers.image.description",
	"org.opencontainers.image.source",
	"org.opencontainers.image.revision",
}

# What the Pond's firewall zone may hold: a name, a description, and the one service that lets IPv6 take an address.
zone_elements := {"zone", "short", "description", "service"}

zone_services := {"dhcpv6-client"}

setid := 3072 # 0o6000: setuid and setgid

sticky := 512 # 0o1000

group_or_other_write := 18 # 0o022

other_write := 2 # 0o002

zone_file := "usr/lib/firewalld/zones/pond.xml"

# Guards every other rule: facts with no files are from the wrong input and would pass most of them.
deny contains msg if {
	count(input.files) < 50
	msg := sprintf("only %d files listed: are these an operating system's facts?", [count(input.files)])
}

# The image

# What the Pond pulls before it switches to a new Mayfly: Mayfly's own list of the images it pins.
deny contains msg if {
	not images_listed
	msg := "usr/lib/mayfly/images.json is missing: the Mayfly in the image must list the images it pins"
}

images_listed if {
	some file in input.files
	file.path == "usr/lib/mayfly/images.json"
}

deny contains msg if {
	input.config.Labels["containers.bootc"] != "1"
	msg := "the image must be a bootc image, labelled containers.bootc=1"
}

deny contains msg if {
	some label in required_labels
	not input.config.Labels[label]
	msg := sprintf("label %s is required", [label])
}

deny contains msg if {
	input.config.Cmd != ["/sbin/init"]
	msg := sprintf("the image must start /sbin/init, not %v", [input.config.Cmd])
}

deny contains msg if {
	some key in ["Entrypoint", "User"]
	set(input.config[key])
	msg := sprintf("the image must not set %s", [key])
}

deny contains msg if {
	some variable in input.config.Env
	regex.match(`(?i)^[a-z_]*(secret|password|passwd|token|api_?key)[a-z_]*=`, variable)
	msg := sprintf("environment variable %s looks like a secret", [split(variable, "=")[0]])
}

deny contains msg if {
	input.size > max_size_mb * 1000000
	msg := sprintf("the image is %d MB, over the %d MB budget", [input.size / 1000000, max_size_mb])
}

# Packages

deny contains msg if {
	some name in added - added_packages
	msg := sprintf("package %s is in the image and not in its base, and isn't one the Pond adds", [name])
}

deny contains msg if {
	some name in added_packages - added
	msg := sprintf("package %s, which the Pond adds, is missing", [name])
}

deny contains msg if {
	some name in removed - removed_packages
	msg := sprintf("package %s is in the base and missing from the image, and isn't one the Pond removes", [name])
}

deny contains msg if {
	some name in removed_packages - removed
	msg := sprintf("package %s, which the Pond removes, is still there", [name])
}

deny contains msg if {
	some file in input.files
	regex.match(forbidden_programs, file.path)
	msg := sprintf("%s must not be in the image", [file.path])
}

deny contains msg if {
	some file in input.files
	endswith(file.path, "/authorized_keys")
	msg := sprintf("%s lets a key in: nothing gets into a Pond but its page", [file.path])
}

# The owner's shell

shell_config := "usr/lib/pond/sshd_config"

shell_unit := "usr/lib/systemd/system/pond-shell.service"

# What sshd is held to when the owner turns the shell on: keys only, for root and mayfly alone, and no way to reach what is beyond
# the box.
shell_settings := {
	"PubkeyAuthentication yes",
	"PasswordAuthentication no",
	"KbdInteractiveAuthentication no",
	"PermitEmptyPasswords no",
	"PermitRootLogin prohibit-password",
	"AuthenticationMethods publickey",
	"AllowUsers root mayfly",
	"AllowTcpForwarding no",
}

deny contains msg if {
	not input.text[shell_config]
	msg := sprintf("%s is missing: the owner's shell has no settings", [shell_config])
}

deny contains msg if {
	some setting in shell_settings
	input.text[shell_config]
	not regex.match(sprintf("(?m)^%s$", [setting]), input.text[shell_config])
	msg := sprintf("%s must say \"%s\"", [shell_config, setting])
}

# Where it listens is for shell.mts to say, which is the tailnet and nowhere else.
deny contains msg if {
	regex.match(`(?mi)^\s*(ListenAddress|Port|Match|PermitUserEnvironment|PermitTunnel|GatewayPorts)\b`, input.text[shell_config])
	msg := sprintf("%s widens what the owner's shell allows, or says where it listens", [shell_config])
}

# Off until the owner gives a key, and run with the Pond's settings alone.
deny contains msg if {
	not regex.match(`(?m)^ConditionPathExists=/var/lib/pond/shell/authorized_keys$`, input.text[shell_unit])
	msg := sprintf("%s must start only while the owner has given a key", [shell_unit])
}

deny contains msg if {
	not regex.match(`(?m)^ExecStart=/usr/sbin/sshd -D -e -f /usr/lib/pond/sshd_config \$SSHD_OPTS$`, input.text[shell_unit])
	msg := sprintf("%s must run sshd with the Pond's settings and the addresses shell.mts chose", [shell_unit])
}

# The USB installer

install_unit := "usr/lib/systemd/system/pond-install.service"

# It asks to erase disks, so it starts on the stick's boot alone, which names its target in the kernel's arguments.
deny contains msg if {
	not regex.match(`(?m)^ConditionKernelCommandLine=systemd\.unit=pond-install\.target$`, object.get(input.text, install_unit, ""))
	msg := sprintf("%s must start only on the USB installer's boot", [install_unit])
}

deny contains msg if {
	regex.match(`(?m)^\[Install\]`, object.get(input.text, install_unit, ""))
	msg := sprintf("%s must not be one that can be turned on", [install_unit])
}

install_policy := "usr/lib/pond/install-home/.config/containers/policy.json"

# What the installer's copy of the running image is held to: a folder and Podman's own storage, both on the stick, and nothing
# from anywhere else.
install_policy_expected := {
	"default": [{"type": "reject"}],
	"transports": {
		"oci": {"": [{"type": "insecureAcceptAnything"}]},
		"containers-storage": {"": [{"type": "insecureAcceptAnything"}]},
	},
}

deny contains msg if {
	json.unmarshal(object.get(input.text, install_policy, "{}")) != install_policy_expected
	msg := sprintf("%s must take what is already on the stick, and nothing else", [install_policy])
}

# What starts

deny contains msg if {
	some unit in enabled - (enabled_by_the_pond | enabled_by_fedora)
	msg := sprintf("unit %s is turned on, and isn't one the Pond expects", [unit])
}

deny contains msg if {
	some unit in (enabled_by_the_pond | enabled_by_fedora) - enabled
	msg := sprintf("unit %s, which the Pond expects, isn't turned on", [unit])
}

deny contains msg if {
	some unit in static - turned_on_by_packages
	msg := sprintf("unit %s is turned on by a package under usr/lib, and isn't one the Pond expects", [unit])
}

deny contains msg if {
	some unit in turned_on_by_packages - static
	msg := sprintf("unit %s, which a package turned on under usr/lib, no longer is: update the list", [unit])
}

deny contains msg if {
	masked != masked_units
	msg := sprintf("the masked units must be %v, not %v", [masked_units, masked])
}

deny contains msg if {
	aliases != unit_aliases
	msg := sprintf("the units' other names changed: %v", [(object.keys(aliases) | object.keys(unit_aliases)) - {name | some name, target in aliases; unit_aliases[name] == target}])
}

# Privilege

deny contains msg if {
	some path in setid_found - setid_files
	msg := sprintf("%s is setuid or setgid, and isn't one the Pond expects", [path])
}

deny contains msg if {
	some path in setid_files - setid_found
	msg := sprintf("%s was setuid or setgid and no longer is, or is gone: update the list", [path])
}

deny contains msg if {
	some entry in {entry | some entry in input.capabilities} - capabilities
	msg := sprintf("%s holds capabilities, and isn't one the Pond expects", [entry])
}

deny contains msg if {
	some entry in capabilities - {entry | some entry in input.capabilities}
	msg := sprintf("%s no longer holds its capabilities, or is gone: update the list", [entry])
}

deny contains msg if {
	some file in input.files
	not file.type in {"symlink", "hardlink"}
	bits.and(file.mode, other_write) != 0
	not sticky_directory(file)
	msg := sprintf("%s is writable by anyone", [file.path])
}

deny contains msg if {
	some file in input.files
	regex.match(`^usr/lib/(pond|mayfly)(/|$)`, file.path)
	not owned_by_root_read_only(file)
	msg := sprintf("%s must be owned by root and writable by root alone", [file.path])
}

deny contains msg if {
	some file in input.files
	startswith(file.path, "etc/sudoers.d/")
	msg := sprintf("%s: nobody on a Pond gets sudo", [file.path])
}

# Accounts

deny contains msg if {
	some account in accounts("etc/shadow")
	not regex.match(`^[!*]`, account[1])
	msg := sprintf("account %s can sign in: its password isn't locked", [account[0]])
}

deny contains msg if {
	some account in accounts("etc/passwd")
	account[2] == "0"
	account[0] != "root"
	msg := sprintf("account %s is root under another name", [account[0]])
}

deny contains msg if {
	some path in ["etc/subuid", "etc/subgid"]
	input.text[path] != "mayfly:524288:65536\n"
	msg := sprintf("%s must give mayfly, and nobody else, its range of ids for rootless Podman", [path])
}

# The system

deny contains msg if {
	not regex.match(`(?m)^SELINUX=enforcing$`, input.text["etc/selinux/config"])
	msg := "SELinux must be enforcing in etc/selinux/config"
}

deny contains msg if {
	some file in input.files
	startswith(file.path, "usr/lib/bootc/kargs.d/")
	msg := sprintf("%s: the Pond sets no kernel arguments", [file.path])
}

# The firewall

# The box takes its own image only as signed with the key it carries: updates included. And the policy's default is to
# refuse: bootc won't update from a system that accepts anything by default, so an accepting default is no update at all.
deny contains msg if {
	not signed_updates
	msg := sprintf("etc/containers/policy.json must refuse by default and take %s only when signed with %s", [updates, update_key])
}

updates := "ghcr.io/mayfly-labs/pond"

update_key := "/etc/pki/containers/pond.pub"

signed_updates if {
	policy := json.unmarshal(input.text["etc/containers/policy.json"])
	policy.default == [{"type": "reject"}]
	[rule] := policy.transports.docker[updates]
	rule.type == "sigstoreSigned"
	update_key in rule.keyPaths
}

deny contains msg if {
	not regex.match(`(?m)^DefaultZone=pond$`, input.text["etc/firewalld/firewalld.conf"])
	msg := "the firewall's default zone must be pond"
}

deny contains msg if {
	some file in input.files
	startswith(file.path, "etc/firewalld/zones/")
	msg := sprintf("%s: zones are set in the image under usr/lib, where an update replaces them", [file.path])
}

deny contains msg if {
	not input.text[zone_file]
	msg := sprintf("%s is missing", [zone_file])
}

deny contains msg if {
	some element in zone_found - zone_elements
	msg := sprintf("the pond zone has a <%s>: it may hold only %v", [element, zone_elements])
}

deny contains msg if {
	text := input.text[zone_file]
	services := {match[1] | some match in regex.find_all_string_submatch_n(`<service\s+name="([^"]*)"\s*/>`, text, -1)}
	services != zone_services
	msg := sprintf("the pond zone lets in %v: it may let in only %v", [services, zone_services])
}

deny contains msg if {
	regex.match(`<zone[^>]+>`, input.text[zone_file])
	msg := "the pond zone must keep the default target, which refuses what it doesn't let in"
}

added := {name | some name in input.packages.added}

removed := {name | some name in input.packages.removed}

# Links under etc/systemd/system and etc/systemd/user, by their path from etc/systemd.
unit_links := {path: file.target |
	some file in input.files
	file.type == "symlink"
	startswith(file.path, "etc/systemd/")
	path := trim_prefix(file.path, "etc/systemd/")
	regex.match(`^(system|user)/`, path)
}

in_a_wants_folder(path) if regex.match(`\.(wants|requires)/[^/]+$`, path)

enabled := {path | some path, _ in unit_links; in_a_wants_folder(path)}

masked := {path | some path, target in unit_links; target == "/dev/null"}

aliases := {path: target | some path, target in unit_links; not in_a_wants_folder(path); target != "/dev/null"}

# Links under the .wants, .requires and .upholds folders of usr/lib/systemd, by their path from usr/lib/systemd.
static := {path |
	some file in input.files
	regex.match(`^usr/lib/systemd/(system|user)/[^/]+\.(wants|requires|upholds)/[^/]+$`, file.path)
	path := trim_prefix(file.path, "usr/lib/systemd/")
}

# The image keeps a second copy of every file in its ostree repository, under sysroot.
setid_found := {file.path |
	some file in input.files
	file.type == "file"
	bits.and(file.mode, setid) != 0
	not startswith(file.path, "sysroot/")
}

zone_found := {match[1] | some match in regex.find_all_string_submatch_n(`<([a-z-]+)`, input.text[zone_file], -1)}

# The lines of a file like /etc/passwd, each split into its fields.
accounts(path) := [split(line, ":") | some line in split(trim_space(input.text[path]), "\n")]

set(value) if {
	value != null
	value != ""
	value != []
}

sticky_directory(file) if {
	file.type == "directory"
	bits.and(file.mode, sticky) != 0
}

owned_by_root_read_only(file) if {
	file.uid == 0
	file.gid == 0
	bits.and(file.mode, group_or_other_write) == 0
}
