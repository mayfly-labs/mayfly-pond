package containerfile_test

import data.containerfile

digest := "@sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"

lint := "bootc container lint --fatal-warnings"

good := [
	{"Cmd": "comment", "Flags": null, "Value": ["The Pond"], "JSON": false},
	{"Cmd": "from", "Flags": [], "Value": [concat("", ["quay.io/fedora/fedora-bootc:45", digest])], "JSON": false},
	{"Cmd": "run", "Flags": [], "Value": ["dnf --assumeyes --setopt=install_weak_deps=False install firewalld tailscale     && dnf --assumeyes remove openssh-server && dnf clean all && rm --recursive --force /run/dnf /var/lib/dnf"], "JSON": false},
	{"Cmd": "copy", "Flags": [], "Value": ["rootfs/", "/"], "JSON": false},
	{"Cmd": "run", "Flags": [], "Value": [concat(" && ", [
		"sed --in-place 's/^DefaultZone=.*/DefaultZone=pond/' /etc/firewalld/firewalld.conf",
		"systemctl enable firewalld.service",
		"systemctl --global enable mayfly.service",
		lint,
	])], "JSON": false},
	{"Cmd": "arg", "Flags": [], "Value": ["REVISION"], "JSON": false},
	{"Cmd": "label", "Flags": [], "Value": [
		"org.opencontainers.image.title", "\"t\"", "=",
		"org.opencontainers.image.description", "\"d\"", "=",
		"org.opencontainers.image.source", "\"s\"", "=",
		"org.opencontainers.image.revision", "\"r\"", "=",
	], "JSON": false},
]

with_command(command) := array.concat(good, [command])

replacing(cmd, command) := array.concat([c | some c in good; c.Cmd != cmd], [command])

from(image) := {"Cmd": "from", "Flags": [], "Value": [image], "JSON": false}

# A Containerfile whose only RUN is this step, then the lint the build must end with.
running(step) := replacing("run", {"Cmd": "run", "Flags": [], "Value": [concat(" && ", [step, lint])], "JSON": false})

refuses(step) if {
	count(containerfile.deny) == 1 with input as running(step)
}

test_a_good_containerfile_passes if {
	count(containerfile.deny) == 0 with input as good
}

test_from_is_fedora_bootc if {
	count(containerfile.deny) == 1 with input as replacing("from", from(concat("", ["docker.io/library/fedora:45", digest])))
}

test_from_must_be_pinned_by_digest if {
	every image in ["quay.io/fedora/fedora-bootc:45", "quay.io/fedora/fedora-bootc:45@sha256:abc"] {
		count(containerfile.deny) == 1 with input as replacing("from", from(image))
	}
}

test_one_from_only if {
	count(containerfile.deny) == 1 with input as with_command(from(concat("", ["quay.io/fedora/fedora-bootc:45", digest])))
	count(containerfile.deny) > 0 with input as [c | some c in good; c.Cmd != "from"]
}

test_other_instructions_are_refused if {
	every cmd in ["add", "user", "entrypoint", "cmd", "expose", "volume", "env", "shell", "onbuild"] {
		count(containerfile.deny) == 1 with input as with_command({"Cmd": cmd, "Flags": [], "Value": ["x"], "JSON": false})
	}
}

test_copy_takes_only_rootfs if {
	every copy in [
		{"Flags": [], "Value": ["extra/", "/"]},
		{"Flags": [], "Value": ["rootfs/", "/usr/"]},
		{"Flags": ["--chmod=4755"], "Value": ["rootfs/", "/"]},
		{"Flags": ["--from=docker.io/library/alpine"], "Value": ["rootfs/", "/"]},
	] {
		count(containerfile.deny) == 1 with input as with_command(object.union(copy, {"Cmd": "copy", "JSON": false}))
	}
}

mayfly := {"Cmd": "copy", "Flags": [concat("", ["--from=ghcr.io/jgalego/mayfly-pond", digest])], "Value": ["/mayfly", "/usr/lib/mayfly"], "JSON": false}

test_mayfly_comes_from_its_own_image_pinned_by_digest if {
	count(containerfile.deny) == 0 with input as with_command(mayfly)
}

test_mayfly_comes_from_nowhere_else_and_goes_nowhere_else if {
	every copy in [
		{"Flags": ["--from=ghcr.io/jgalego/mayfly-pond:main"], "Value": ["/mayfly", "/usr/lib/mayfly"]},
		{"Flags": ["--from=ghcr.io/jgalego/mayfly-pond@sha256:abc"], "Value": ["/mayfly", "/usr/lib/mayfly"]},
		{"Flags": [concat("", ["--from=ghcr.io/someone/mayfly-pond", digest])], "Value": ["/mayfly", "/usr/lib/mayfly"]},
		{"Flags": [concat("", ["--from=ghcr.io/jgalego/mayfly-pond", digest])], "Value": ["/mayfly", "/usr/bin"]},
		{"Flags": [concat("", ["--from=ghcr.io/jgalego/mayfly-pond", digest])], "Value": ["/", "/usr/lib/mayfly"]},
		{"Flags": [concat("", ["--from=ghcr.io/jgalego/mayfly-pond", digest]), "--chmod=4755"], "Value": ["/mayfly", "/usr/lib/mayfly"]},
	] {
		count(containerfile.deny) == 1 with input as with_command(object.union(copy, {"Cmd": "copy", "JSON": false}))
	}
}

test_arg_is_revision_only if {
	count(containerfile.deny) == 1 with input as with_command({"Cmd": "arg", "Flags": [], "Value": ["API_KEY"], "JSON": false})
}

test_labels_are_required if {
	count(containerfile.deny) == 4 with input as [c | some c in good; c.Cmd != "label"]
}

test_steps_are_joined_by_and_only if {
	every step in [
		"dnf clean all; rm --recursive --force /var/x",
		"dnf clean all | sed --in-place x /etc/y",
		"dnf clean all > /etc/shadow",
		"dnf --assumeyes install $(curl example.com)",
		"dnf --assumeyes install `id`",
		"dnf clean all \\\n rm",
	] {
		count(containerfile.deny) > 0 with input as running(step)
	}
}

test_only_listed_programs_run if {
	every step in ["curl https://example.com/install.sh", "bash install.sh", "npm install left-pad", "pip install x", "chmod u+s /usr/bin/node-24", "useradd admin", "firewall-offline-cmd --set-default-zone=public", "true"] {
		refuses(step)
	}
}

test_dnf_installs_by_name_from_fedora if {
	every step in [
		"dnf --assumeyes --setopt=install_weak_deps=False install https://example.com/x.rpm",
		"dnf --assumeyes --setopt=install_weak_deps=False install ./x.rpm",
		"dnf --assumeyes --setopt=install_weak_deps=False --nogpgcheck install x",
		"dnf --assumeyes --setopt=install_weak_deps=False --enablerepo=updates-testing install x",
		"dnf --assumeyes --setopt=install_weak_deps=False --repofrompath=x,https://example.com install x",
		"dnf --assumeyes copr enable someone/something",
		"dnf --assumeyes upgrade",
		"dnf --assumeyes --setopt=install_weak_deps=False install x remove y",
	] {
		refuses(step)
	}
}

test_dnf_installs_without_weak_dependencies if {
	refuses("dnf --assumeyes install nodejs24")
}

test_systemctl_only_turns_units_on_and_off if {
	every step in ["systemctl start sshd.service", "systemctl set-default graphical.target", "systemctl enable", "systemctl enable /tmp/x.service", "systemctl edit firewalld.service"] {
		refuses(step)
	}
}

test_rm_only_clears_run_and_var if {
	every step in [
		"rm --recursive --force /etc/selinux/config",
		"rm --recursive --force /usr/lib/firewalld/zones/pond.xml",
		"rm --recursive --force /var/../etc/shadow",
		"rm --recursive --force /",
		"rm /var/log/dnf5.log",
		"rm --recursive --force",
	] {
		refuses(step)
	}
}

test_sed_only_sets_the_default_zone if {
	every step in [
		"sed --in-place 's/^DefaultZone=.*/DefaultZone=public/' /etc/firewalld/firewalld.conf",
		"sed --in-place 's/^root:[^:]*/root:/' /etc/shadow",
		"sed --in-place 's/enforcing/permissive/' /etc/selinux/config",
	] {
		refuses(step)
	}
}

test_bootc_only_lints if {
	refuses("bootc switch quay.io/someone/else")
	refuses("bootc container lint")
}

# The rules read the steps in the order they run, not sorted.
test_the_last_step_is_the_last_one_written if {
	count(containerfile.deny) == 1 with input as replacing("run", {"Cmd": "run", "Flags": [], "Value": [concat(" && ", [lint, "systemctl enable z.service"])], "JSON": false})
	count(containerfile.deny) == 0 with input as replacing("run", {"Cmd": "run", "Flags": [], "Value": [concat(" && ", ["systemctl enable z.service", lint])], "JSON": false})
}

test_the_build_ends_with_lint if {
	count(containerfile.deny) == 1 with input as replacing("run", {"Cmd": "run", "Flags": [], "Value": ["dnf clean all"], "JSON": false})
	count(containerfile.deny) == 1 with input as replacing("run", {"Cmd": "run", "Flags": [], "Value": [concat(" && ", [lint, "dnf clean all"])], "JSON": false})
}
