//go:build unix

package runner

import "syscall"

func processGroup() int {
	pgid, err := syscall.Getpgid(0)
	if err != nil {
		return -1
	}
	return pgid
}
