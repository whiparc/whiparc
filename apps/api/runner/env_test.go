package runner

import (
	"go/ast"
	"go/parser"
	"go/token"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

func TestChildEnvRunValuesOverrideInheritedOnes(t *testing.T) {
	t.Setenv("TF_LOG", "TRACE")
	call := toolCall{Env: childEnv(nil, []string{"TF_LOG=INFO", "RUN_ONLY=a=b"})}
	assertEnv(t, call, "TF_LOG", "INFO")
	assertEnv(t, call, "RUN_ONLY", "a=b")
}

func TestChildEnvIsNeverNil(t *testing.T) {
	for _, name := range slices.Concat(inheritedEnvVars, windowsEnvVars) {
		t.Setenv(name, "") // registers the restore
		if err := os.Unsetenv(name); err != nil {
			t.Fatal(err)
		}
	}
	env := childEnv(nil, nil)
	if env == nil {
		t.Fatal("childEnv(nil, nil) = nil, which exec.Cmd treats as inherit everything")
	}
	if len(env) != 0 {
		t.Errorf("childEnv(nil, nil) with no allowlisted variables set has %d entries, want 0", len(env))
	}
}

func TestRunnerStartsProcessesOnlyThroughChildCommand(t *testing.T) {
	sources, err := filepath.Glob("*.go")
	if err != nil {
		t.Fatal(err)
	}
	forbidden := []string{"exec.Command", "exec.CommandContext", "os.Environ", "os.StartProcess", "syscall.Exec", "syscall.ForkExec"}
	qualified := func(expr ast.Expr) string {
		if sel, ok := expr.(*ast.SelectorExpr); ok {
			if pkg, ok := sel.X.(*ast.Ident); ok {
				return pkg.Name + "." + sel.Sel.Name
			}
		}
		return ""
	}

	fset := token.NewFileSet()
	for _, path := range sources {
		if strings.HasSuffix(path, "_test.go") || path == "env.go" {
			continue
		}
		file, err := parser.ParseFile(fset, path, nil, 0)
		if err != nil {
			t.Fatal(err)
		}
		ast.Inspect(file, func(n ast.Node) bool {
			switch n := n.(type) {
			case *ast.SelectorExpr:
				if name := qualified(n); slices.Contains(forbidden, name) {
					t.Errorf("%s: %s bypasses the child environment allowlist; use childCommand", fset.Position(n.Pos()), name)
				}
			case *ast.CompositeLit:
				// Taking a *exec.Cmd is fine; building one by hand is not.
				if qualified(n.Type) == "exec.Cmd" {
					t.Errorf("%s: exec.Cmd literal bypasses the child environment allowlist; use childCommand", fset.Position(n.Pos()))
				}
			}
			return true
		})
	}
}
