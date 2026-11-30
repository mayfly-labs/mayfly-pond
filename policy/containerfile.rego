# What the Pond's Containerfile may do. Checked with: conftest test --parser dockerfile --namespace containerfile
# What the image it builds may be is in image.rego.
package containerfile

# conftest test passes the instructions as one flat list.
commands contains command if {
	some command in input
}

base := "quay.io/fedora/fedora-bootc:"

# An operating system boots: it has no user, entrypoint or port of its own to set.
instructions := {"comment", "from", "run", "copy", "arg", "label"}

# The only programs a RUN may start.
programs := {"bootc", "dnf", "rm", "sed", "systemctl"}

required_labels := {
	"org.opencontainers.image.title",
	"org.opencontainers.image.description",
	"org.opencontainers.image.source",
	"org.opencontainers.image.revision",
}

# Guards every other rule: a policy that sees no FROM is reading the wrong input and would pass anything.
deny contains msg if {
	count(froms) != 1
	msg := sprintf("expected one FROM, found %d: is this the Pond's Containerfile?", [count(froms)])
}

deny contains msg if {
	some from in froms
	not startswith(from, base)
	msg := sprintf("FROM %s: the Pond builds on %s", [from, base])
}

deny contains msg if {
	some from in froms
	not regex.match(`@sha256:[0-9a-f]{64}$`, from)
	msg := sprintf("FROM %s must be pinned by digest", [from])
}

deny contains msg if {
	some command in commands
	not command.Cmd in instructions
	msg := sprintf("%s: only %s may be used", [upper(command.Cmd), concat(", ", sort([upper(name) | some name in instructions; name != "comment"]))])
}

# Everything the image adds of ours comes from rootfs/, as it is in the repository, and Mayfly from the image its own CI
# builds, signs and attests, pinned by digest, into a folder of its own.
deny contains msg if {
	some command in commands
	command.Cmd == "copy"
	not copies_rootfs(command)
	not copies_mayfly(command)
	msg := sprintf("COPY %s: only `COPY rootfs/ /`, and `COPY --from=%s@sha256:… /mayfly /usr/lib/mayfly`", [concat(" ", array.concat(command.Flags, command.Value)), mayfly_image])
}

deny contains msg if {
	some command in commands
	command.Cmd == "arg"
	command.Value != ["REVISION"]
	msg := sprintf("ARG %s: the build takes only REVISION", [concat(" ", command.Value)])
}

deny contains msg if {
	some label in required_labels
	not label_set(label)
	msg := sprintf("LABEL %s is required", [label])
}

# With only && between them, each step is one program and its arguments, which the rules below can read.
deny contains msg if {
	some run in runs
	regex.match("[;|<>$`\\\\]", run)
	msg := sprintf("RUN %s: steps are joined by && alone, with no pipes, redirects, substitutions or escapes", [run])
}

deny contains msg if {
	some step in steps
	not step[0] in programs
	msg := sprintf("RUN %s: only %s may run during the build", [concat(" ", step), concat(", ", sort(programs))])
}

# Packages come from Fedora's repositories, by name, checked against its keys, and bring only what they need.
deny contains msg if {
	some step in steps
	step[0] == "dnf"
	not dnf_allowed(step)
	msg := sprintf("RUN %s: dnf may install or remove packages by name, with --assumeyes, or `clean all`", [concat(" ", step)])
}

deny contains msg if {
	some step in steps
	step[0] == "dnf"
	"install" in step
	not "--setopt=install_weak_deps=False" in step
	msg := sprintf("RUN %s: install with --setopt=install_weak_deps=False, so nothing comes that wasn't asked for", [concat(" ", step)])
}

# Units are turned on and off by name. Which ones end up on is for image.rego.
deny contains msg if {
	some step in steps
	step[0] == "systemctl"
	not systemctl_allowed(step)
	msg := sprintf("RUN %s: systemctl may enable, disable or mask units, for the system or with --global", [concat(" ", step)])
}

# Only what a build leaves behind is removed.
deny contains msg if {
	some step in steps
	step[0] == "rm"
	not rm_allowed(step)
	msg := sprintf("RUN %s: rm may clear paths under /run and /var, with --recursive --force", [concat(" ", step)])
}

deny contains msg if {
	some step in steps
	step[0] == "sed"
	not sed_allowed(step)
	msg := sprintf("RUN %s: sed may only set the firewall's default zone", [concat(" ", step)])
}

deny contains msg if {
	some step in steps
	step[0] == "bootc"
	step != lint
	msg := sprintf("RUN %s: bootc may only run `%s`", [concat(" ", step), concat(" ", lint)])
}

# The build ends by checking what it built.
deny contains msg if {
	last_step != lint
	msg := sprintf("the last RUN must end with `%s`", [concat(" ", lint)])
}

lint := ["bootc", "container", "lint", "--fatal-warnings"]

# Read from the input itself, which keeps the instructions in order and every repeat of one.
froms := [command.Value[0] | some command in input; command.Cmd == "from"]

runs := [command.Value[0] | some command in input; command.Cmd == "run"]

# Every step of every RUN, in order, as its words.
ordered_steps := [words |
	some run in runs
	some part in split(run, "&&")
	words := regex.split(`\s+`, trim_space(part))
]

steps contains step if {
	some step in ordered_steps
}

last_step := ordered_steps[count(ordered_steps) - 1]

mayfly_image := "ghcr.io/jgalego/mayfly-pond"

copies_mayfly(command) if {
	[flag] := command.Flags
	regex.match(`^--from=ghcr\.io/jgalego/mayfly-pond@sha256:[0-9a-f]{64}$`, flag)
	command.Value == ["/mayfly", "/usr/lib/mayfly"]
}

copies_rootfs(command) if {
	count(command.Flags) == 0
	command.Value == ["rootfs/", "/"]
}

label_set(label) if {
	some command in commands
	command.Cmd == "label"
	some value in command.Value
	value == label
}

package_name := `^[a-z0-9][a-z0-9+._-]*$`

dnf_allowed(step) if {
	step == ["dnf", "clean", "all"]
}

dnf_allowed(step) if {
	verbs := {word | some word in step; word in {"install", "remove"}}
	count(verbs) == 1
	every word in array.slice(step, 1, count(step)) {
		dnf_word(word)
	}
}

dnf_word(word) if word in {"install", "remove", "--assumeyes", "--setopt=install_weak_deps=False"}

dnf_word(word) if regex.match(package_name, word)

unit_name := `^[A-Za-z0-9@:._-]+\.(service|socket|timer|target|path)$`

systemctl_allowed(step) if {
	rest := array.slice(step, 1, count(step))
	args := [word | some word in rest; word != "--global"]
	args[0] in {"enable", "disable", "mask"}
	count(args) > 1
	every unit in array.slice(args, 1, count(args)) {
		regex.match(unit_name, unit)
	}
}

rm_allowed(step) if {
	array.slice(step, 0, 3) == ["rm", "--recursive", "--force"]
	count(step) > 3
	every path in array.slice(step, 3, count(step)) {
		regex.match(`^/(run|var)/[A-Za-z0-9._/-]+$`, path)
		not contains(path, "..")
	}
}

sed_allowed(step) if {
	step == ["sed", "--in-place", "'s/^DefaultZone=.*/DefaultZone=pond/'", "/etc/firewalld/firewalld.conf"]
}
