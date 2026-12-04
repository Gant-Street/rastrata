package cli

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sort"
	"strings"
	"testing"

	"github.com/Gant-Street/rastrata/apps/terminal/internal/api"
	"github.com/Gant-Street/rastrata/apps/terminal/internal/buildinfo"
)

// The command line on its own is the package for a person whose books are in a hosted business: the program that the package script
// stamps with Edition=cli. It has no service, data directory or owner key on the computer, so it goes to the hosted service unless it
// is told otherwise, answers the commands that look after a local service with one plain sentence, and does not list them.

// commandLineOnly makes this process the command line on its own for one test.
func commandLineOnly(t *testing.T) {
	t.Helper()
	unavailable := api.ServiceUnavailable
	buildinfo.Channel, buildinfo.Edition = "installed", "cli"
	configureForBuild()
	t.Cleanup(func() {
		buildinfo.Channel, buildinfo.Edition = "development", "whole"
		api.ServiceUnavailable = unavailable
	})
}

// localCommands are the commands that look after a service, or books, on this computer.
var localCommands = []string{
	"backup create", "backup drill", "backup folder", "backup verify",
	"bankfeed accounts", "bankfeed connect", "bankfeed disconnect", "bankfeed link",
	"bankfeed settings", "bankfeed status", "bankfeed sync", "bankfeed unlink",
	"export verify", "import-export", "install", "logs",
	"plugin token-create", "plugin token-list", "plugin token-revoke",
	"restore", "start", "stop", "stripe sync",
	"tokens activity", "tokens create", "tokens list", "tokens revoke",
}

var localAliases = []string{
	"backup configure", "backup list", "backup status", "book setup",
}

func TestTheCommandsForALocalServiceAreTheOnesMarkedLocal(t *testing.T) {
	var marked []string
	for name, command := range commands {
		if command.Local {
			marked = append(marked, name)
		}
	}
	sort.Strings(marked)
	if strings.Join(marked, ",") != strings.Join(localCommands, ",") {
		t.Fatalf("a command that needs a service on this computer must say so (Local: true), and the command line on its own answers each of them:\n  marked %v\n  listed %v", marked, localCommands)
	}
}

func TestTheCommandLineOnlyGoesToTheHostedServiceUnlessToldOtherwise(t *testing.T) {
	commandLineOnly(t)
	t.Setenv("RASTRATA_API_URL", "")
	if got := defaultEndpoint(); got != "https://app.rastrata.com" {
		t.Fatalf("the default is the hosted service: %s", got)
	}
	if got := defaults().Endpoint; got != "https://app.rastrata.com" {
		t.Fatalf("with no RASTRATA_API_URL the endpoint is the hosted service: %s", got)
	}
	t.Setenv("RASTRATA_API_URL", "http://127.0.0.1:4010")
	if got := defaults().Endpoint; got != "http://127.0.0.1:4010" {
		t.Fatalf("RASTRATA_API_URL still wins: %s", got)
	}
	// Its credentials are an agent's token: there is no owner key of a service on this computer to find.
	none := func(string) string { return "" }
	if credential, err := api.CredentialFromEnvironment(none); err != nil || credential != "" {
		t.Fatalf("no owner key is looked for: %q %v", credential, err)
	}
}

func TestTheCommandLineOnlyAnswersTheCommandsOfALocalServiceInOneSentence(t *testing.T) {
	commandLineOnly(t)
	allLocal := append(append([]string{}, localCommands...), localAliases...)
	for _, name := range allLocal {
		var out, diagnostics bytes.Buffer
		exit := Runner{Output: &out, Diagnostics: &diagnostics}.Run(context.Background(), strings.Fields(name))
		_, _, code := envelope(t, out.String())
		if exit != 2 || code != "not_in_this_package" {
			t.Errorf("%s: exit %d, code %q: %s", name, exit, code, out.String())
		}
		said := diagnostics.String()
		if !strings.Contains(said, "rastrata "+name+" is not part of the command line on its own") || !strings.Contains(said, "https://app.rastrata.com/") || !strings.Contains(said, "rastrata agent status") {
			t.Errorf("%s does not say what this is, where the books are and what to run instead: %q", name, said)
		}
		for _, wrong := range []string{"Run rastrata", "run rastrata", "bun run", "install.sh", "data directory"} {
			if strings.Contains(said, wrong) {
				t.Errorf("%s sends a person to something this package does not have (%q): %q", name, wrong, said)
			}
		}

		// Asking --help or `help <local-cmd>` on Edition=cli must also be blocked.
		out.Reset()
		diagnostics.Reset()
		helpExit := Runner{Output: &out, Diagnostics: &diagnostics}.Run(context.Background(), append(strings.Fields(name), "--help"))
		_, _, helpCode := envelope(t, out.String())
		if helpExit != 2 || helpCode != "not_in_this_package" {
			t.Errorf("%s --help: expected not_in_this_package (exit 2), got exit=%d code=%q out=%s", name, helpExit, helpCode, out.String())
		}
	}
}

func TestTheCommandLineOnlyHelpIsAboutAHostedWorkspace(t *testing.T) {
	commandLineOnly(t)
	var out, diagnostics bytes.Buffer
	if exit := (Runner{Output: &out, Diagnostics: &diagnostics}).Run(context.Background(), []string{"help"}); exit != 0 {
		t.Fatalf("help: %d", exit)
	}
	concise := out.String()
	if strings.Contains(concise, "LOCAL SERVICE") || strings.Contains(concise, "bankfeed") || strings.Contains(concise, "tokens") || strings.Contains(concise, "backup") {
		t.Errorf("concise help on Edition=cli must not advertise local service commands:\n%s", concise)
	}
	for _, want := range []string{"login", "logout", "connect", "workspaces", "https://app.rastrata.com", "rastrata help all"} {
		if !strings.Contains(concise, want) {
			t.Errorf("concise help does not say %q:\n%s", want, concise)
		}
	}

	out.Reset()
	if exit := (Runner{Output: &out, Diagnostics: &diagnostics}).Run(context.Background(), []string{"help", "all"}); exit != 0 {
		t.Fatalf("help all: %d", exit)
	}
	help := out.String()
	for _, name := range append(append([]string{}, localCommands...), localAliases...) {
		if strings.Contains(help, "\n  "+name+" ") {
			t.Errorf("help all lists %q, which this package does not have", name)
		}
	}
	for _, hiddenOp := range []string{
		"banks.offer", "banks.receive", "stripe.link",
		"book.retire", "book.unretire", "book.access", "book.usage",
		"members.add", "members.setRole", "members.remove",
		"inbox.texts", "taxSummary.get",
		"book.setup", "tokens.create", "bankfeed.sync", "backup.create", "stripe.sync",
		"plugins.createToken", "plugins.listTokens", "plugins.revokeToken",
	} {
		if strings.Contains(help, "\n  "+hiddenOp+" ") {
			t.Errorf("help all leaks hidden/local op %q on Edition=cli", hiddenOp)
		}
	}
	for _, want := range []string{"\n  agent init ", "\n  agent status ", "\n  login ", "\n  logout ", "(default https://app.rastrata.com)", "Your books live at https://app.rastrata.com/", "rastrata connect CODE", "\n  connect ", "Connection: https://app.rastrata.com"} {
		if !strings.Contains(help, want) {
			t.Errorf("help all does not say %q", want)
		}
	}
	for _, wrong := range []string{"Start the Bun service", "login service", "owner of an open service", "RASTRATA_OWNER_KEY_FILE", "127.0.0.1:4010", "Book: local-book", "--book ID", "—"} {
		if strings.Contains(help, wrong) {
			t.Errorf("help all contains forbidden text (%q)", wrong)
		}
	}
	// Group help on Edition=cli also omits local-only subcommands.
	for _, tc := range []struct {
		group  string
		forbid string
	}{
		{"stripe", "sync"},
		{"plugin", "token-create"},
		{"book", "setup"},
	} {
		out.Reset()
		if exit := (Runner{Output: &out, Diagnostics: &diagnostics}).Run(context.Background(), []string{tc.group, "--help"}); exit != 0 {
			t.Fatalf("%s --help: exit %d", tc.group, exit)
		}
		if strings.Contains(out.String(), "\n  "+tc.forbid+" ") {
			t.Errorf("%s --help leaked local-only command %q on Edition=cli:\n%s", tc.group, tc.forbid, out.String())
		}
	}
}

func TestTheCommandLineOnlyStatusWhoamiAndOpenWorkForHostedBooks(t *testing.T) {
	commandLineOnly(t)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"version": api.Version, "bookId": "local-book", "ok": true,
			"data": map[string]any{
				"enabled": true, "bookId": "local-book", "setup": nil, "mode": "hosted",
				"permissions": []string{"read", "draft", "post", "configure", "correct", "close"},
				"head":        nil,
				"principal":   map[string]any{"kind": "token", "tokenId": "0123456789abcdef", "label": "Studio Mac", "expiresAt": "2027-06-01T00:00:00.000Z"},
				"ownerAccess": "key",
			},
		})
	}))
	t.Cleanup(srv.Close)

	for _, cmd := range []string{"status", "whoami"} {
		var out, diag bytes.Buffer
		exit := (Runner{Output: &out, Diagnostics: &diag}).Run(context.Background(), []string{cmd, "--endpoint", srv.URL, "--format", "text"})
		if exit != 0 {
			t.Fatalf("hosted %s failed (exit %d): out=%s diag=%s", cmd, exit, out.String(), diag.String())
		}
		for _, want := range []string{"Connected", "Studio Mac", "Auto", "June 1, 2027"} {
			if !strings.Contains(out.String(), want) {
				t.Errorf("hosted %s missing %q:\n%s", cmd, want, out.String())
			}
		}
	}

	var out, diag bytes.Buffer
	exit := (Runner{Output: &out, Diagnostics: &diag}).Run(context.Background(), []string{"open", "--print", "--format", "text"})
	if exit != 0 || strings.TrimSpace(out.String()) != "https://app.rastrata.com/" {
		t.Fatalf("hosted open --print: exit=%d out=%q diag=%q", exit, out.String(), diag.String())
	}
}

func TestTheCommandLineOnlyDoesNotSendAPersonToStartAService(t *testing.T) {
	commandLineOnly(t)
	if strings.Contains(api.ServiceUnavailable, "rastrata start") || strings.Contains(api.ServiceUnavailable, "rastrata status") || !strings.Contains(api.ServiceUnavailable, "RASTRATA_API_URL") {
		t.Fatalf("a connection that failed: %q", api.ServiceUnavailable)
	}
	run := runAgent(t, "http://127.0.0.1:1", "agent", "status")
	if run.exit != 4 {
		t.Fatalf("a workspace that does not answer should exit 4: %d %s", run.exit, run.out)
	}
	if !strings.Contains(run.out, "did not answer") || strings.Contains(run.out, "start it with") || strings.Contains(run.out, "bun run") {
		t.Fatalf("the note for a workspace that does not answer: %s", run.out)
	}
}

func TestTheWholePackageStillHasItsServiceCommands(t *testing.T) {
	buildinfo.Channel = "installed"
	t.Cleanup(func() { buildinfo.Channel = "development" })
	var out, diagnostics bytes.Buffer
	if exit := (Runner{Output: &out, Diagnostics: &diagnostics}).Run(context.Background(), []string{"help", "all"}); exit != 0 {
		t.Fatalf("help all: %d", exit)
	}
	for _, name := range localCommands {
		if !strings.Contains(out.String(), "\n  "+name+" ") {
			t.Errorf("the package with the service must list %q", name)
		}
	}
	if strings.Contains(out.String(), "not part of the command line on its own") {
		t.Error("the package with the service is not the command line on its own")
	}
}
