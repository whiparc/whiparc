package main

import (
	"errors"
	"io/fs"
	"log"
	"os"
	"runtime"
)

// restrictSQLiteFiles limits the SQLite database and its side files to the API's
// own user. The files are created world-readable, and the Terraform and Ansible
// processes the runner starts as a separate account must not be able to read
// users, sessions or stored credentials from them.
//
// A failure is logged, not fatal: the API still works, and the isolation is
// weaker than it should be.
func restrictSQLiteFiles(dbPath string) {
	if runtime.GOOS == "windows" {
		return // modes are not enforced there
	}
	for _, suffix := range []string{"", "-wal", "-shm", "-journal"} {
		path := dbPath + suffix
		if err := os.Chmod(path, 0o600); err != nil && !errors.Is(err, fs.ErrNotExist) {
			log.Printf("[DB] Warning: could not restrict permissions on %s: %v\n", path, err)
		}
	}
}
