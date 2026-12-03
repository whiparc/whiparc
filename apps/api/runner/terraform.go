package runner

import (
	"fmt"
	"os"
	"path"
	"strings"
	"time"
)

// terraformInitTimeLimit bounds `terraform init`. It runs under a lock shared by
// every project, so a hung provider or module download must not hold it forever.
const terraformInitTimeLimit = 15 * time.Minute

// commandTimeLimit returns how long a command may run before it is killed, or 0
// for no limit.
func commandTimeLimit(name string, args []string) time.Duration {
	if name == "terraform" && len(args) > 0 && args[0] == "init" {
		return terraformInitTimeLimit
	}
	return 0
}

// terraformFileName returns the base name of a bundle path that is a Terraform
// configuration file directly inside terraform/.
func terraformFileName(filePath string) (string, bool) {
	dir, name := path.Split(path.Clean(filePath))
	if dir != "terraform/" || strings.ContainsRune(name, '\\') || !isTerraformConfig(name) {
		return "", false
	}
	return name, true
}

// pluginCacheEnv points Terraform at a provider cache shared by all projects, so
// that each workspace does not keep its own copy of every provider. A cache
// directory set by the operator wins.
func pluginCacheEnv(ws workspace) ([]string, error) {
	dir := os.Getenv("TF_PLUGIN_CACHE_DIR")
	managed := dir == ""
	if managed {
		dir = ws.pluginCacheDir()
	}
	if err := os.MkdirAll(dir, 0755); err != nil {
		return nil, err
	}
	// Terraform writes the cache as the runner account. A directory the operator
	// chose is theirs to set up.
	if managed {
		cache, err := openConfinedDir(dir)
		if err != nil {
			return nil, err
		}
		defer cache.Close()
		if err := cache.handOver(); err != nil {
			return nil, fmt.Errorf("handing the plugin cache to the runner account: %w", err)
		}
	}
	return []string{
		"TF_PLUGIN_CACHE_DIR=" + dir,
		// Without this, Terraform 1.4+ downloads again for every directory that
		// has no lock file entry yet. These lock files never leave the host.
		"TF_PLUGIN_CACHE_MAY_BREAK_DEPENDENCY_LOCK_FILE=true",
	}, nil
}

func runTerraformInit(ws workspace, tfDir string, forceCopy bool, env []string, redactor *SecretRedactor, logChan chan<- string) error {
	terraformInitMu.Lock()
	defer terraformInitMu.Unlock()
	return spawnCommand("terraform", ws.initArgs(tfDir, forceCopy), tfDir, env, redactor, logChan)
}
