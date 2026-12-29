//go:build !windows

package main

import "syscall"

// spareFromCtrlC starts a process that Ctrl+C in this terminal does not reach.
func spareFromCtrlC() *syscall.SysProcAttr {
	return &syscall.SysProcAttr{Setpgid: true}
}
