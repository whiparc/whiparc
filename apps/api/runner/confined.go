package runner

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
)

// The API writes the run's files, patches them between phases and removes them
// afterwards. When children run as a separate account they own the directory
// those files are in, and they can leave anything there: a symlink named
// terraform/main.tf, a directory replaced by a link to /etc, a hard link to a
// file the API owns. A root-owned API that followed such an entry would write
// where the account itself cannot, which defeats the separation.
//
// confinedDir does every API-side operation through an os.Root, which refuses
// any path that leaves the directory through a symlink, and replaces existing
// entries rather than writing through them.
type confinedDir struct {
	root *os.Root
	id   *runnerIdentity // nil when children run as the API's own user
}

// openConfinedDir opens an existing directory. A configured runner account that
// cannot be used is an error.
func openConfinedDir(dir string) (*confinedDir, error) {
	id, err := configuredRunner()
	if err != nil {
		return nil, err
	}
	root, err := os.OpenRoot(dir)
	if err != nil {
		return nil, err
	}
	return &confinedDir{root: root, id: id}, nil
}

func (c *confinedDir) Close() error { return c.root.Close() }

// lchown gives one entry to the runner account without following a symlink.
func (c *confinedDir) lchown(rel string) error {
	if c.id == nil {
		return nil
	}
	return c.root.Lchown(rel, c.id.UID, c.id.GID)
}

// mkdirAll creates rel and its parents, each owned by the runner account.
func (c *confinedDir) mkdirAll(rel string) error {
	rel = filepath.Clean(rel)
	if rel == "." {
		return nil
	}
	current := ""
	for _, part := range strings.Split(filepath.ToSlash(rel), "/") {
		current = filepath.Join(current, part)
		switch err := c.root.Mkdir(current, 0o755); {
		case err == nil:
			if err := c.lchown(current); err != nil {
				return err
			}
		case errors.Is(err, fs.ErrExist):
		default:
			return err
		}
	}
	return nil
}

// writeFile replaces rel with a new regular file. Whatever was there, including a
// symlink or a hard link, is removed first, never written through.
func (c *confinedDir) writeFile(rel string, data []byte, perm fs.FileMode) error {
	if err := c.mkdirAll(filepath.Dir(rel)); err != nil {
		return err
	}
	if err := c.root.Remove(rel); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	f, err := c.root.OpenFile(rel, os.O_WRONLY|os.O_CREATE|os.O_EXCL, perm)
	if err != nil {
		return err
	}
	if _, err := f.Write(data); err != nil {
		f.Close()
		return err
	}
	if c.id != nil {
		if err := f.Chown(c.id.UID, c.id.GID); err != nil {
			f.Close()
			return err
		}
	}
	return f.Close()
}

// readFile reads rel only if it is a regular file, so that a FIFO or device left
// in its place cannot block or surprise the API.
func (c *confinedDir) readFile(rel string) ([]byte, error) {
	info, err := c.root.Lstat(rel)
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() {
		return nil, fmt.Errorf("%s is not a regular file", rel)
	}
	return c.root.ReadFile(rel)
}

// remove and removeAll never follow a symlink out of the directory. A missing
// entry is not an error.
func (c *confinedDir) remove(rel string) error {
	if err := c.root.Remove(rel); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	return nil
}

func (c *confinedDir) removeAll(rel string) error { return c.root.RemoveAll(rel) }

// handOver gives every entry below the directory to the runner account. It makes
// directories that earlier versions created as root usable, and covers entries
// the API created. It never follows a symlink, and it skips a regular file with
// more than one link, whose inode may also be a file elsewhere that the runner
// account must not own.
func (c *confinedDir) handOver() error {
	if c.id == nil {
		return nil
	}
	return fs.WalkDir(c.root.FS(), ".", func(rel string, d fs.DirEntry, err error) error {
		if err != nil {
			// Another run's Terraform may be changing the shared plugin cache.
			if rel != "." && errors.Is(err, fs.ErrNotExist) {
				return nil
			}
			return err
		}
		info, err := d.Info()
		if err != nil {
			if errors.Is(err, fs.ErrNotExist) {
				return nil
			}
			return err
		}
		uid, gid, links, ok := ownerOf(info)
		if !ok || (uid == c.id.UID && gid == c.id.GID) {
			return nil
		}
		if info.Mode().IsRegular() && links > 1 {
			return nil
		}
		if err := c.root.Lchown(rel, c.id.UID, c.id.GID); err != nil && !errors.Is(err, fs.ErrNotExist) {
			return err
		}
		return nil
	})
}

// secretsDir holds one run's credential files, outside every workspace. It is
// owned by the API and not writable by the runner account, which can open the
// files in it but cannot add, replace or rename any.
type secretsDir struct {
	path string
	id   *runnerIdentity
}

func newSecretsDir() (*secretsDir, error) {
	id, err := configuredRunner()
	if err != nil {
		return nil, err
	}
	path, err := os.MkdirTemp("", "whiparc-run-*")
	if err != nil {
		return nil, err
	}
	if id != nil {
		// Traversable but not listable.
		if err := os.Chmod(path, 0o711); err != nil {
			_ = os.RemoveAll(path)
			return nil, err
		}
	}
	return &secretsDir{path: path, id: id}, nil
}

// write creates name exclusively with mode 0600, owned by the runner account,
// and returns its path.
func (s *secretsDir) write(name string, data []byte) (string, error) {
	path := filepath.Join(s.path, name)
	f, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		return "", err
	}
	if _, err := f.Write(data); err != nil {
		f.Close()
		return "", err
	}
	if s.id != nil {
		if err := f.Chown(s.id.UID, s.id.GID); err != nil {
			f.Close()
			return "", err
		}
	}
	return path, f.Close()
}

func (s *secretsDir) remove() { _ = os.RemoveAll(s.path) }
