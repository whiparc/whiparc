//go:build unix

package runner

import (
	"io/fs"
	"os"
	"os/exec"
	"syscall"
)

func canSwitchUser() bool { return os.Geteuid() == 0 }

// applyRunner makes cmd start as id: no supplementary groups, and its own
// process group so that endRun can reach everything the command left behind.
func applyRunner(cmd *exec.Cmd, id *runnerIdentity) {
	cmd.SysProcAttr = &syscall.SysProcAttr{
		Credential: &syscall.Credential{
			Uid:    uint32(id.UID),
			Gid:    uint32(id.GID),
			Groups: []uint32{},
		},
		Setpgid: true,
	}
}

// killProcessGroup ends every process the command started and left running, such
// as a daemon from a client playbook. A daemon that calls setsid is outside the
// group and not reached.
func killProcessGroup(cmd *exec.Cmd) {
	if cmd.Process == nil || cmd.SysProcAttr == nil || !cmd.SysProcAttr.Setpgid {
		return
	}
	_ = syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL)
}

// ownerOf returns a file's owner and link count from its Lstat result.
func ownerOf(info fs.FileInfo) (uid, gid int, links uint64, ok bool) {
	st, ok := info.Sys().(*syscall.Stat_t)
	if !ok {
		return 0, 0, 0, false
	}
	return int(st.Uid), int(st.Gid), uint64(st.Nlink), true
}
