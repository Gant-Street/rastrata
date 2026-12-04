package cli

import (
	"bytes"
	"context"
	"strings"
	"testing"
)

func TestCompletionGeneratesValidScriptsForAllShellsAndRespectsEdition(t *testing.T) {
	shells := []struct {
		shell string
		want  []string
	}{
		{"bash", []string{"_rastrata_completions", "complete -F _rastrata_completions rastrata", "inbox", "reports", "login", "logout"}},
		{"zsh", []string{"#compdef rastrata", "_describe", "compdef _rastrata rastrata", "inbox", "reports", "login"}},
		{"fish", []string{"complete -c rastrata", "__fish_use_subcommand", "__fish_seen_subcommand_from inbox", "-l workspace"}},
		{"powershell", []string{"Register-ArgumentCompleter -Native -CommandName rastrata", "'inbox'", "'reports'", "'--workspace'"}},
	}

	for _, tc := range shells {
		var out, diag bytes.Buffer
		exit := (Runner{Output: &out, Diagnostics: &diag}).Run(context.Background(), []string{"completion", tc.shell})
		if exit != 0 {
			t.Fatalf("completion %s failed (exit %d): %s", tc.shell, exit, diag.String())
		}
		for _, w := range tc.want {
			if !strings.Contains(out.String(), w) {
				t.Errorf("completion %s missing %q", tc.shell, w)
			}
		}
	}

	// Edition=cli omits local-only commands/groups and --book.
	commandLineOnly(t)
	var out, diag bytes.Buffer
	if exit := (Runner{Output: &out, Diagnostics: &diag}).Run(context.Background(), []string{"completion", "bash"}); exit != 0 {
		t.Fatalf("completion bash on cli edition failed: %d", exit)
	}
	for _, forbid := range []string{"bankfeed", "tokens", "backup", "--book"} {
		if strings.Contains(out.String(), forbid) {
			t.Errorf("completion bash on Edition=cli leaked %q", forbid)
		}
	}

	// Missing or invalid shell exits 2.
	for _, args := range [][]string{{"completion"}, {"completion", "csh"}} {
		out.Reset()
		diag.Reset()
		if exit := (Runner{Output: &out, Diagnostics: &diag}).Run(context.Background(), args); exit != 2 {
			t.Errorf("%v: expected exit 2, got %d", args, exit)
		}
	}
}
