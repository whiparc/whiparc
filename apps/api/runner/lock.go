package runner

import "sync"

// Runs of one project share its workspace and Terraform state, so only one may
// be in progress. The locks are in memory: they protect a single API process.
var (
	projectLocksMu sync.Mutex
	projectLocks   = map[string]bool{}
)

// TryLockProject takes the run lock of a project without blocking. ok is false
// when a run already holds it. release is safe to call more than once.
func TryLockProject(projectID string) (release func(), ok bool) {
	projectLocksMu.Lock()
	defer projectLocksMu.Unlock()
	if projectLocks[projectID] {
		return nil, false
	}
	projectLocks[projectID] = true

	var once sync.Once
	return func() {
		once.Do(func() {
			projectLocksMu.Lock()
			defer projectLocksMu.Unlock()
			delete(projectLocks, projectID)
		})
	}, true
}

// terraformInitMu serialises `terraform init` across projects: Terraform does
// not guarantee that the shared plugin cache is safe for concurrent use.
var terraformInitMu sync.Mutex
