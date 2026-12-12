package runner

import (
	"fmt"
	"math"
	"os"
	"os/user"
	"strconv"
	"strings"
)

// runnerUserEnv names the unprivileged account that runs Terraform, Ansible,
// kubectl, git and curl. Unset means they run as the API's own user.
//
// The API image sets it to "runner". The account is created there with no
// supplementary groups, and the API stays root so that it can start processes as
// that account. A child running as the API's own user can read the API's memory
// and environment through /proc (verified), so withholding variables alone does
// not protect the API's secrets from a client-supplied playbook or Terraform
// configuration.
const runnerUserEnv = "WHIPARC_RUNNER_USER"

// runnerIdentity is the account children run as.
type runnerIdentity struct {
	Name string
	UID  int
	GID  int
	Home string
}

// configuredRunner returns the identity named by WHIPARC_RUNNER_USER, or nil
// when it is unset. A configured identity that cannot be used is an error, never
// a silent fall back to running as the API's own user.
func configuredRunner() (*runnerIdentity, error) {
	name := strings.TrimSpace(os.Getenv(runnerUserEnv))
	if name == "" {
		return nil, nil
	}
	if !canSwitchUser() {
		return nil, fmt.Errorf("%s=%s requires the API to run as root on Linux or another Unix", runnerUserEnv, name)
	}
	account, err := user.Lookup(name)
	if err != nil {
		return nil, fmt.Errorf("%s=%s: %w", runnerUserEnv, name, err)
	}
	uidParsed, err := strconv.ParseUint(account.Uid, 10, 32)
	if err != nil {
		return nil, fmt.Errorf("%s=%s: unusable uid %q", runnerUserEnv, name, account.Uid)
	}
	gidParsed, err := strconv.ParseUint(account.Gid, 10, 32)
	if err != nil {
		return nil, fmt.Errorf("%s=%s: unusable gid %q", runnerUserEnv, name, account.Gid)
	}
	// Bound both IDs to int32 so the int conversion below cannot overflow on a
	// 32-bit platform.
	if uidParsed > math.MaxInt32 || gidParsed > math.MaxInt32 {
		return nil, fmt.Errorf("%s=%s: uid %q or gid %q is out of range", runnerUserEnv, name, account.Uid, account.Gid)
	}
	uid := int(uidParsed)
	gid := int(gidParsed)
	if uid == 0 || gid == 0 {
		return nil, fmt.Errorf("%s=%s: the runner account must not be root", runnerUserEnv, name)
	}
	return &runnerIdentity{Name: account.Username, UID: uid, GID: gid, Home: account.HomeDir}, nil
}

// describeRunner is the line a run's log opens with, so that an operator can see
// which mode a run used.
func describeRunner(inDocker bool) string {
	id, err := configuredRunner()
	switch {
	case err != nil:
		return fmt.Sprintf("[ERROR] Child processes cannot start: %v", err)
	case id != nil:
		return fmt.Sprintf("[RUNNER] Child processes run as %s (uid %d), separate from the API", id.Name, id.UID)
	case inDocker:
		return fmt.Sprintf("[WARNING] %s is not set: Terraform, Ansible and kubectl run as the API's own user and can read its secrets", runnerUserEnv)
	default:
		return ""
	}
}
