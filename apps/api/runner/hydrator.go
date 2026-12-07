package runner

import (
	"encoding/json"
	"fmt"
	"io/fs"
	"path/filepath"
	"regexp"
	"strings"
)

// HydrateDynamicParameters executes 'terraform output -json' in the tfSubdir under runDir,
// then replaces {{ nodes.node.output }} expressions inside configuration files in the runner directory.
// runEnv is the run's Terraform environment, which a remote state backend needs to read outputs.
func HydrateDynamicParameters(runDir string, tfSubdir string, runEnv []string) error {
	tfDir := filepath.Join(runDir, tfSubdir)

	// 1. Run terraform output -json
	cmd := childCommand(runEnv, "terraform", "output", "-json")
	cmd.Dir = tfDir
	outBytes, err := cmd.Output()
	if err != nil {
		// Non-fatal if no outputs exist or if Terraform hasn't run yet
		return nil
	}

	var tfOutputs map[string]struct {
		Value interface{} `json:"value"`
	}
	if err := json.Unmarshal(outBytes, &tfOutputs); err != nil {
		return fmt.Errorf("failed to parse terraform output json: %w", err)
	}

	// 2. Compile match regexes
	// Supports: {{ nodes.node_name.output_key }}, {{ node_name.output_key }}
	reExpr := regexp.MustCompile(`{{\s*(?:nodes\.)?([a-zA-Z0-9_-]+)\.([a-zA-Z0-9_-]+)\s*}}`)

	// 3. Walk runDir to find target files (.ini, .yml, .yaml, .json, .txt).
	//
	// Terraform and Ansible have already run here, so the tree holds whatever
	// their content left in it. It is walked and rewritten through a confined
	// directory (see confined.go): a symlink, FIFO or hard link planted by that
	// content is skipped rather than followed.
	files, err := openConfinedDir(runDir)
	if err != nil {
		return err
	}
	defer files.Close()

	err = fs.WalkDir(files.root.FS(), ".", func(path string, d fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if d.IsDir() {
			// Skip hidden or build directories
			if d.Name() == ".terraform" || d.Name() == "terraform.tfstate.d" || d.Name() == ".git" {
				return fs.SkipDir
			}
			return nil
		}
		if !d.Type().IsRegular() {
			return nil
		}

		// Process only config, script, template files
		ext := strings.ToLower(filepath.Ext(path))
		name := strings.ToLower(d.Name())
		if ext == ".ini" || ext == ".yml" || ext == ".yaml" || ext == ".json" || ext == ".txt" || name == "hosts.ini" {
			info, infoErr := d.Info()
			if infoErr != nil {
				return nil
			}
			// A file with other links may be the same inode as one outside
			// runDir.
			if _, _, links, ok := ownerOf(info); ok && links > 1 {
				return nil
			}
			rel := filepath.FromSlash(path)

			// Read contents
			contentBytes, fileErr := files.readFile(rel)
			if fileErr != nil {
				return nil // skip unreadable files
			}

			content := string(contentBytes)
			original := content

			// Replace matching expressions
			content = reExpr.ReplaceAllStringFunc(content, func(match string) string {
				sub := reExpr.FindStringSubmatch(match)
				if len(sub) < 3 {
					return match
				}
				nodeName, outputKey := sub[1], sub[2]

				// Try combinations of lookup keys:
				// e.g. "aws_instance_web_server_public_ip", "aws_instance_web_server.public_ip", "public_ip"
				keys := []string{
					nodeName + "_" + outputKey,
					nodeName + "." + outputKey,
					outputKey,
				}

				for _, key := range keys {
					if val, exists := tfOutputs[key]; exists {
						return fmt.Sprintf("%v", val.Value)
					}
				}
				return match
			})

			// Write back only if changed
			if content != original {
				if writeErr := files.writeFile(rel, []byte(content), info.Mode().Perm()); writeErr != nil {
					return writeErr
				}
			}
		}
		return nil
	})

	return err
}
