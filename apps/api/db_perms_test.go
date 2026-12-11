package main

import (
	"os"
	"path/filepath"
	"runtime"
	"testing"
)

func TestRestrictSQLiteFiles(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("file modes are not enforced on Windows")
	}
	dir := t.TempDir()
	db := filepath.Join(dir, "dev.db")
	for _, name := range []string{"dev.db", "dev.db-wal", "dev.db-shm"} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte("x"), 0o644); err != nil {
			t.Fatal(err)
		}
	}

	restrictSQLiteFiles(db) // dev.db-journal does not exist: not an error

	for _, name := range []string{"dev.db", "dev.db-wal", "dev.db-shm"} {
		info, err := os.Stat(filepath.Join(dir, name))
		if err != nil {
			t.Fatal(err)
		}
		if got := info.Mode().Perm(); got != 0o600 {
			t.Errorf("%s mode = %o, want 600", name, got)
		}
	}
}
