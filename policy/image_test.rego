package image_test

import data.image

zone := `<?xml version="1.0" encoding="utf-8"?>
<zone>
  <short>Pond</short>
  <description>Nothing comes in.</description>
  <service name="dhcpv6-client"/>
</zone>
`

file(path, mode) := {"path": path, "mode": mode, "uid": 0, "gid": 0, "type": "file"}

link(path, target) := {"path": path, "mode": 511, "uid": 0, "gid": 0, "type": "symlink", "target": target}

units := array.concat(
	[link(concat("", ["etc/systemd/", unit]), "/usr/lib/systemd/unit") | some unit in image.enabled_by_the_pond | image.enabled_by_fedora],
	array.concat(
		[link(concat("", ["etc/systemd/", unit]), "/dev/null") | some unit in image.masked_units],
		[link(concat("", ["etc/systemd/", name]), target) | some name, target in image.unit_aliases],
	),
)

packaged := [link(concat("", ["usr/lib/systemd/", unit]), "../unit") | some unit in image.turned_on_by_packages]

privileged := [file(path, 2541) | some path in image.setid_files] # 0o4755

ours := [file("usr/lib/pond/setup.mts", 420), file("usr/lib/mayfly/mayfly-pond.mjs", 420), file("usr/lib/mayfly/images.json", 420), file(image.zone_file, 420)]

good := {
	"config": {
		"Cmd": ["/sbin/init"],
		"Env": ["PATH=/usr/bin"],
		"Labels": {
			"containers.bootc": "1",
			"org.opencontainers.image.title": "t",
			"org.opencontainers.image.description": "d",
			"org.opencontainers.image.source": "s",
			"org.opencontainers.image.revision": "r",
		},
	},
	"size": 2200000000,
	"files": array.concat(units, array.concat(privileged, array.concat(ours, packaged))),
	"packages": {"added": sort(image.added_packages), "removed": sort(image.removed_packages)},
	"capabilities": sort(image.capabilities),
	"text": {
		"etc/passwd": "root:x:0:0:Super User:/root:/bin/bash\nbin:x:1:1:bin:/bin:/usr/sbin/nologin\n",
		"etc/shadow": "root:*:::::::\nbin:*:::::::\navahi:!*:::::::\n",
		"etc/selinux/config": "# How SELinux runs.\nSELINUX=enforcing\nSELINUXTYPE=targeted\n",
		"etc/firewalld/firewalld.conf": "# firewalld\nDefaultZone=pond\nLogDenied=off\n",
		"etc/subuid": "mayfly:524288:65536\n",
		"etc/subgid": "mayfly:524288:65536\n",
		"usr/lib/firewalld/zones/pond.xml": zone,
		"etc/containers/policy.json": signed_policy,
		"usr/lib/pond/sshd_config": shell_config,
		"usr/lib/systemd/system/pond-shell.service": shell_unit,
		"usr/lib/systemd/system/pond-install.service": install_unit,
		"usr/lib/pond/install-home/.config/containers/policy.json": json.marshal(image.install_policy_expected),
	},
}

test_the_installers_policy_takes_nothing_from_elsewhere if {
	wider := object.union(image.install_policy_expected, {"transports": {"docker": {"": [{"type": "insecureAcceptAnything"}]}}})
	refuses(with_text(image.install_policy, json.marshal(wider)))
	refuses(with_text(image.install_policy, json.marshal(object.union(image.install_policy_expected, {"default": [{"type": "insecureAcceptAnything"}]}))))
	refuses(object.union(object.remove(good, ["text"]), {"text": object.remove(good.text, [image.install_policy])}))
}

install_unit := "[Unit]\nConditionKernelCommandLine=systemd.unit=pond-install.target\n\n[Service]\nExecStart=/usr/bin/node-24 /usr/lib/pond/installer.mts\n"

test_the_installer_starts_on_the_sticks_boot_alone if {
	refuses(with_text(image.install_unit, replace(install_unit, "ConditionKernelCommandLine=systemd.unit=pond-install.target", "")))
	refuses(with_text(image.install_unit, concat("", [install_unit, "\n[Install]\nWantedBy=multi-user.target\n"])))
	refuses(object.union(object.remove(good, ["text"]), {"text": object.remove(good.text, [image.install_unit])}))
}

shell_config := concat("\n", [
	"# The owner's shell.",
	"HostKey /var/lib/pond/shell/ssh_host_ed25519_key",
	"PubkeyAuthentication yes",
	"PasswordAuthentication no",
	"KbdInteractiveAuthentication no",
	"PermitEmptyPasswords no",
	"PermitRootLogin prohibit-password",
	"AuthenticationMethods publickey",
	"AllowUsers root mayfly",
	"AllowTcpForwarding no",
	"",
])

shell_unit := concat("\n", [
	"[Unit]",
	"ConditionPathExists=/var/lib/pond/shell/authorized_keys",
	"[Service]",
	"ExecStart=/usr/sbin/sshd -D -e -f /usr/lib/pond/sshd_config $SSHD_OPTS",
	"",
])

signed_policy := json.marshal({
	"default": [{"type": "reject"}],
	"transports": {"docker": {"ghcr.io/mayfly-labs/pond": [{"type": "sigstoreSigned", "keyPaths": ["/etc/pki/containers/pond.pub"], "signedIdentity": {"type": "matchRepository"}}]}},
})

with_file(extra) := object.union(good, {"files": array.concat(good.files, [extra])})

without_file(path) := object.union(good, {"files": [f | some f in good.files; f.path != path]})

with_config(change) := object.union(good, {"config": object.union(good.config, change)})

with_text(path, text) := object.union(good, {"text": object.union(good.text, {path: text})})

refuses(facts) if {
	count(image.deny) == 1 with input as facts
}

test_a_good_image_passes if {
	count(image.deny) == 0 with input as good
}

test_facts_without_files_are_refused if {
	count(image.deny) > 0 with input as object.union(good, {"files": []})
}

test_the_image_is_a_bootc_image_that_starts_init if {
	refuses(with_config({"Labels": object.union(good.config.Labels, {"containers.bootc": "0"})}))
	refuses(with_config({"Cmd": ["/bin/bash"]}))
	refuses(with_config({"Entrypoint": ["/usr/bin/node-24"]}))
	refuses(with_config({"User": "mayfly"}))
}

test_an_unset_entrypoint_or_user_passes if {
	count(image.deny) == 0 with input as with_config({"Entrypoint": null, "User": ""})
}

# object.union merges what it's given into what is there, so the labels go before the one that stays comes back.
test_labels_are_required if {
	unlabelled := object.union(object.remove(good.config, ["Labels"]), {"Labels": {"containers.bootc": "1"}})
	count(image.deny) == 4 with input as object.union(object.remove(good, ["config"]), {"config": unlabelled})
}

test_secrets_in_the_environment_are_refused if {
	every variable in ["TS_AUTHKEY_TOKEN=x", "API_KEY=x", "password=x"] {
		refuses(with_config({"Env": ["PATH=/usr/bin", variable]}))
	}
}

test_an_image_over_budget_is_refused if {
	refuses(object.union(good, {"size": 2400000001}))
}

test_packages_are_exactly_the_ponds if {
	refuses(object.union(good, {"packages": {"added": array.concat(good.packages.added, ["nodejs24-npm"]), "removed": good.packages.removed}}))
	refuses(object.union(good, {"packages": {"added": [name | some name in good.packages.added; name != "greenboot"], "removed": good.packages.removed}}))
	refuses(object.union(good, {"packages": {"added": good.packages.added, "removed": ["selinux-policy-targeted"]}}))
	refuses(object.union(good, {"packages": {"added": good.packages.added, "removed": ["openssh-server"]}}))
}

# One refusal for each, checked together.
test_other_ways_in_and_other_engines_are_refused if {
	paths := [
		"usr/sbin/dropbear", "usr/libexec/cockpit-ws", "usr/sbin/telnetd", "usr/bin/x11vnc",
		"usr/bin/npm", "usr/bin/pip3", "usr/bin/gcc", "usr/local/bin/make",
		"usr/bin/docker", "usr/bin/dockerd", "usr/bin/kubelet", "usr/local/bin/k3s",
	]
	count(image.deny) == count(paths) with input as object.union(good, {"files": array.concat(good.files, [file(path, 493) | some path in paths])})
}

test_what_only_sounds_like_them_passes if {
	count(image.deny) == 0 with input as with_file(file("etc/selinux/targeted/active/modules/100/rshd", 420))
	count(image.deny) == 0 with input as with_file(file("usr/bin/podman", 493))
}

# The owner's shell is sshd with the Pond's settings: keys only, for root only, off until a key is given.
test_the_owners_shell_keeps_its_settings if {
	every setting in image.shell_settings {
		refuses(with_text(image.shell_config, replace(shell_config, setting, "# gone")))
	}
	refuses(object.union(object.remove(good, ["text"]), {"text": object.remove(good.text, [image.shell_config])}))
}

test_the_owners_shell_says_nothing_of_where_it_listens_or_what_it_allows_beyond if {
	every extra in ["ListenAddress 0.0.0.0", "  listenaddress ::", "Port 2222", "Match all", "PermitUserEnvironment yes", "PermitTunnel yes", "GatewayPorts yes"] {
		refuses(with_text(image.shell_config, concat("\n", [shell_config, extra, ""])))
	}
}

test_the_owners_shell_runs_only_with_a_key_and_the_ponds_settings if {
	refuses(with_text(image.shell_unit, replace(shell_unit, "ConditionPathExists=/var/lib/pond/shell/authorized_keys", "")))
	refuses(with_text(image.shell_unit, replace(shell_unit, "-f /usr/lib/pond/sshd_config", "-f /etc/ssh/sshd_config")))
	refuses(with_text(image.shell_unit, replace(shell_unit, " $SSHD_OPTS", " -o ListenAddress=0.0.0.0")))
}

test_the_shell_is_not_turned_on_by_the_image if {
	refuses(with_file(link("etc/systemd/system/multi-user.target.wants/sshd.socket", "/usr/lib/systemd/system/sshd.socket")))
}

test_the_mayfly_in_the_image_lists_the_images_it_pins if {
	refuses(without_file("usr/lib/mayfly/images.json"))
}

test_units_a_package_turns_on_are_exactly_the_expected if {
	every folder in ["system/multi-user.target.wants", "system/sockets.target.requires", "user/default.target.upholds"] {
		refuses(with_file(link(concat("", ["usr/lib/systemd/", folder, "/new.service"]), "../new.service")))
	}
	refuses(without_file("usr/lib/systemd/system/multi-user.target.wants/getty.target"))
}

test_authorized_keys_are_refused if {
	refuses(with_file(file("root/.ssh/authorized_keys", 384)))
}

test_units_are_exactly_the_expected if {
	refuses(with_file(link("etc/systemd/system/multi-user.target.wants/sshd.service", "/usr/lib/systemd/system/sshd.service")))
	refuses(with_file(link("etc/systemd/system/timers.target.wants/rpm-ostree-countme.timer", "/usr/lib/systemd/system/rpm-ostree-countme.timer")))
	refuses(with_file(link("etc/systemd/user/default.target.wants/other.service", "/usr/lib/systemd/user/other.service")))
	refuses(without_file("etc/systemd/system/multi-user.target.wants/firewalld.service"))
	refuses(without_file("etc/systemd/system/multi-user.target.wants/greenboot-healthcheck.service"))
}

test_the_update_timer_stays_masked if {
	refuses(without_file("etc/systemd/system/bootc-fetch-apply-updates.timer"))
	refuses(with_file(link("etc/systemd/system/firewalld.service", "/dev/null")))
}

test_units_other_names_are_exactly_the_expected if {
	refuses(with_file(link("etc/systemd/system/default.target", "/usr/lib/systemd/system/rescue.target")))
	refuses(with_file(link("etc/systemd/system/sshd.service", "/usr/lib/systemd/system/sshd.service")))
}

test_setuid_files_are_exactly_the_expected if {
	refuses(with_file(file("usr/bin/node-24", 2541)))
	refuses(with_file(file("usr/local/bin/helper", 1517))) # 0o2755, setgid
	refuses(without_file("usr/bin/sudo"))
}

test_the_ostree_copies_of_setuid_files_pass if {
	count(image.deny) == 0 with input as with_file(file("sysroot/ostree/repo/objects/b8/05b3.file", 2541))
}

test_capabilities_are_exactly_the_expected if {
	refuses(object.union(good, {"capabilities": array.concat(good.capabilities, ["/usr/bin/node-24 cap_net_bind_service=ep"])}))
	refuses(object.union(good, {"capabilities": [entry | some entry in good.capabilities; not startswith(entry, "/usr/bin/newuidmap")]}))
}

test_files_writable_by_anyone_are_refused if {
	refuses(with_file(file("etc/motd", 438))) # 0o666
	refuses(with_file({"path": "var/shared", "mode": 511, "uid": 0, "gid": 0, "type": "directory"}))
}

test_sticky_directories_and_links_pass if {
	count(image.deny) == 0 with input as with_file({"path": "tmp", "mode": 1023, "uid": 0, "gid": 0, "type": "directory"})
	count(image.deny) == 0 with input as with_file(link("usr/bin/node", "node-24"))
}

test_the_ponds_files_belong_to_root_alone if {
	refuses(with_file(file("usr/lib/pond/extra.ts", 436))) # 0o664
	refuses(with_file({"path": "usr/lib/mayfly/extra.ts", "mode": 420, "uid": 1000, "gid": 0, "type": "file"}))
	refuses(with_file({"path": "usr/lib/mayfly/extra.ts", "mode": 420, "uid": 0, "gid": 1000, "type": "file"}))
}

test_nobody_gets_sudo if {
	refuses(with_file(file("etc/sudoers.d/mayfly", 288)))
}

test_every_password_is_locked if {
	every entry in ["root::", "root:$y$j9T$abc$def:", "admin:x:"] {
		refuses(with_text("etc/shadow", sprintf("%s:::::::\nbin:*:::::::\n", [entry])))
	}
}

test_root_has_one_name if {
	refuses(with_text("etc/passwd", "root:x:0:0:Super User:/root:/bin/bash\ntoor:x:0:0::/root:/bin/bash\n"))
}

test_only_mayfly_gets_subordinate_ids if {
	refuses(with_text("etc/subuid", "mayfly:524288:65536\nother:600000:65536\n"))
	refuses(with_text("etc/subgid", ""))
}

test_selinux_enforces if {
	every text in ["SELINUX=permissive\n", "SELINUX=disabled\n", "# SELINUX=enforcing\n", ""] {
		refuses(with_text("etc/selinux/config", text))
	}
}

test_kernel_arguments_are_refused if {
	refuses(with_file(file("usr/lib/bootc/kargs.d/10-quiet.toml", 420)))
}

test_updates_are_taken_only_signed_with_the_boxs_key if {
	every text in [
		json.marshal({"default": [{"type": "reject"}], "transports": {"docker": {"ghcr.io/mayfly-labs/pond": [{"type": "insecureAcceptAnything"}]}}}),
		json.marshal({"default": [{"type": "reject"}], "transports": {"docker": {"ghcr.io/mayfly-labs/pond": [{"type": "sigstoreSigned", "keyPaths": ["/tmp/someone.pub"]}]}}}),
		json.marshal({"default": [{"type": "reject"}], "transports": {"docker": {"ghcr.io/mayfly-labs/pond": [{"type": "sigstoreSigned", "keyPaths": ["/etc/pki/containers/pond.pub"]}, {"type": "insecureAcceptAnything"}]}}}),
		json.marshal({"default": [{"type": "reject"}]}),
		"",
	] {
		refuses(with_text("etc/containers/policy.json", text))
	}
}

# bootc refuses to update from a system that accepts anything by default, even when its own image is signed.
test_the_policy_refuses_by_default if {
	signed := {"ghcr.io/mayfly-labs/pond": [{"type": "sigstoreSigned", "keyPaths": ["/etc/pki/containers/pond.pub"], "signedIdentity": {"type": "matchRepository"}}]}
	every fallback in [
		[{"type": "insecureAcceptAnything"}],
		[{"type": "insecureAcceptAnything"}, {"type": "insecureAcceptAnything"}],
		[{"type": "reject"}, {"type": "insecureAcceptAnything"}],
		[],
	] {
		text := json.marshal({"default": fallback, "transports": {"docker": signed}})
		refuses(with_text("etc/containers/policy.json", text))
	}
	count(image.deny) > 0 with input as with_text("etc/containers/policy.json", json.marshal({"transports": {"docker": signed}}))
}

test_a_policy_without_rules_is_refused if {
	every text in ["{}", "[]", "null"] {
		refuses(with_text("etc/containers/policy.json", text))
	}
}

test_the_default_zone_is_the_ponds if {
	every text in ["DefaultZone=public\n", "#DefaultZone=pond\n", ""] {
		refuses(with_text("etc/firewalld/firewalld.conf", text))
	}
}

test_zones_in_etc_are_refused if {
	refuses(with_file(file("etc/firewalld/zones/public.xml", 420)))
}

test_the_ponds_zone_lets_in_only_what_it_must if {
	count(image.deny) > 0 with input as with_text(image.zone_file, replace(zone, "</zone>", "  <service name=\"ssh\"/>\n</zone>"))
	count(image.deny) > 0 with input as with_text(image.zone_file, replace(zone, "</zone>", "  <port port=\"22\" protocol=\"tcp\"/>\n</zone>"))
	count(image.deny) > 0 with input as with_text(image.zone_file, replace(zone, "</zone>", "  <source address=\"192.168.0.0/16\"/>\n</zone>"))
	count(image.deny) > 0 with input as with_text(image.zone_file, replace(zone, "</zone>", "  <forward/>\n</zone>"))
	count(image.deny) > 0 with input as with_text(image.zone_file, replace(zone, "  <service name=\"dhcpv6-client\"/>\n", ""))
	count(image.deny) > 0 with input as with_text(image.zone_file, replace(zone, "<zone>", "<zone target=\"ACCEPT\">"))
}

test_the_ponds_zone_is_there if {
	refuses(object.union(object.remove(good, ["text"]), {"text": object.remove(good.text, [image.zone_file])}))
}
