//go:build !unix

package runner

import (
	"io/fs"
	"os/exec"
)

func canSwitchUser() bool { return false }

func applyRunner(cmd *exec.Cmd, id *runnerIdentity) {}

func killProcessGroup(cmd *exec.Cmd) {}

func ownerOf(info fs.FileInfo) (uid, gid int, links uint64, ok bool) { return 0, 0, 0, false }
