package runner

import (
	"os"
	"os/exec"
	"runtime"
)

// The API's own environment holds its secrets (session signing key, vault master
// key, database URL, OAuth, billing and mail credentials), and the runner starts
// processes that execute client-supplied Terraform, Ansible and Kubernetes
// content. A child process therefore gets only the variables named here, plus
// what its caller passes in for that run. Never add a secret to these lists.
//
// This limits what a child inherits. It does not sandbox it: client content
// still runs on the API host, as the API's own user.
var inheritedEnvVars = []string{
	// Finding binaries, and the per-user config, cache and plugin directories.
	"PATH", "HOME", "USER", "LOGNAME", "TMPDIR",

	// Locale and time zone. ansible requires a UTF-8 locale.
	"LANG", "LANGUAGE", "LC_ALL", "LC_COLLATE", "LC_CTYPE", "LC_MESSAGES",
	"LC_MONETARY", "LC_NUMERIC", "LC_TIME", "TZ",

	// Outbound proxy. A proxy URL with embedded credentials is visible to
	// children.
	"HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "ALL_PROXY",
	"http_proxy", "https_proxy", "no_proxy", "all_proxy",

	// Custom certificate authority bundles.
	"SSL_CERT_FILE", "SSL_CERT_DIR", "CURL_CA_BUNDLE", "REQUESTS_CA_BUNDLE",
	"GIT_SSL_CAINFO",

	// Operator-controlled Terraform log level. VERBOSE=true overrides it.
	"TF_LOG",
}

// windowsEnvVars are also needed when the API runs directly on Windows (local
// development).
var windowsEnvVars = []string{
	"SystemRoot", "SystemDrive", "windir", "ComSpec", "PATHEXT", "TEMP", "TMP",
	"USERNAME", "USERPROFILE", "HOMEDRIVE", "HOMEPATH", "APPDATA",
	"LOCALAPPDATA", "ProgramData", "ProgramFiles", "ProgramFiles(x86)",
}

// hostEnv returns KEY=VALUE entries for those of names that are set in the API's
// environment.
func hostEnv(names ...string) []string {
	var env []string
	for _, name := range names {
		if value, ok := os.LookupEnv(name); ok {
			env = append(env, name+"="+value)
		}
	}
	return env
}

// childEnv builds a child process environment: the inherited allowlist, then
// runEnv, which wins on conflicts. A child that runs as the runner account gets
// that account's home and name instead of the API's.
func childEnv(id *runnerIdentity, runEnv []string) []string {
	base := hostEnv(inheritedEnvVars...)
	if runtime.GOOS == "windows" {
		base = append(base, hostEnv(windowsEnvVars...)...)
	}
	if id != nil {
		base = append(base, "HOME="+id.Home, "USER="+id.Name, "LOGNAME="+id.Name)
	}
	env := mergeEnvironments(base, runEnv)
	if env == nil {
		// exec.Cmd reads a nil Env as "inherit everything".
		return []string{}
	}
	return env
}

// childCommand is the only place this package may construct a process.
// TestRunnerStartsProcessesOnlyThroughChildCommand enforces that.
//
// When WHIPARC_RUNNER_USER is set the process runs as that account. If the
// account cannot be used the command fails to start: it never runs as the API's
// own user instead.
func childCommand(runEnv []string, name string, args ...string) *exec.Cmd {
	cmd := exec.Command(name, args...)
	id, err := configuredRunner()
	if err != nil && cmd.Err == nil {
		cmd.Err = err
	}
	cmd.Env = childEnv(id, runEnv)
	if id != nil {
		applyRunner(cmd, id)
	}
	return cmd
}
