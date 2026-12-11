package runner

import (
	"fmt"
	"path/filepath"
)

// bundleFilePaths is every file a run may write into its run directory: the
// output of apps/web/app/lib/bundleGenerator.ts's generateBundleFiles, a
// superset of what importer.CompileCanvas emits. A generator that adds a file
// must add it here too.
var bundleFilePaths = map[string]bool{
	"terraform/main.tf":      true,
	"terraform/variables.tf": true,
	"terraform/outputs.tf":   true,
	"ansible/playbook.yml":   true,
	"ansible/hosts.ini":      true,
	"k8s/deployment.yaml":    true,
	"README.md":              true,
}

// ValidateFiles rejects a file list containing any path RunPipeline must not
// write. The paths can come straight from a client request, so callers check the
// whole list before writing any of it.
//
// It checks paths only. It says nothing about whether a file's content is safe
// to execute.
func ValidateFiles(files []FileItem) error {
	for _, file := range files {
		// IsLocal rejects empty and absolute paths, and any path that leaves
		// its base directory after cleaning. The allowlist below is stricter
		// today; this keeps containment if the allowlist is ever loosened.
		if !filepath.IsLocal(file.Path) {
			return fmt.Errorf("invalid file path %q: must be a relative path inside the run directory", file.Path)
		}
		// Matched exactly, without cleaning first: RunPipeline picks its
		// per-file overrides by comparing these same strings, so an alternative
		// spelling such as "./ansible/hosts.ini" would slip past them.
		if !bundleFilePaths[file.Path] {
			return fmt.Errorf("invalid file path %q: not a file the bundle generators produce", file.Path)
		}
	}
	return nil
}
