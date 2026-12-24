package cli

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/Gant-Street/rastrata/apps/terminal/internal/api"
)

func TestHeadlessMissingInputsFailWithoutPrompt(t *testing.T) {
	var out, diagnostics bytes.Buffer
	runner := Runner{Input: strings.NewReader(""), Output: &out, Diagnostics: &diagnostics}
	exit := runner.Run(context.Background(), []string{"drafts", "create", "--request-dir", t.TempDir(), "--json"})
	if exit != 2 || !json.Valid(out.Bytes()) || strings.Contains(out.String(), "\x1b") {
		t.Fatalf("bad headless failure: %d %s", exit, out.String())
	}
	if strings.Contains(strings.ToLower(diagnostics.String()), "enter ") {
		t.Fatal("headless command prompted")
	}
}
func TestOfflineSchemaContainsExactTypesAndCatalog(t *testing.T) {
	var out, diagnostics bytes.Buffer
	runner := Runner{Input: strings.NewReader(""), Output: &out, Diagnostics: &diagnostics}
	if runner.Run(context.Background(), []string{"schema", "journal.prepare"}) != 0 || !json.Valid(out.Bytes()) {
		t.Fatal("schema unavailable offline")
	}
	if !strings.Contains(out.String(), "expectedVersion") || !strings.Contains(out.String(), "PreparedOperation") {
		t.Fatal("schema lacks follow-up information")
	}
}
func TestPipedMalformedInputDoesNotOpenTUI(t *testing.T) {
	called := false
	var out bytes.Buffer
	runner := Runner{Input: strings.NewReader(`{"data":`), Output: &out, Diagnostics: io.Discard, TUI: nil}
	exit := runner.Run(context.Background(), []string{"drafts", "create", "--input", "-"})
	if exit != 2 || called {
		t.Fatal("unexpected interactive fallback")
	}
}

// An agent that asks for one command's options must get that command's, not the manual (which is
// several hundred lines): the first baseline runs spent turns on `inbox list --help` printing it all.
func TestAskingAboutOneCommandPrintsThatCommandAndNotTheManual(t *testing.T) {
	for _, test := range []struct {
		args []string
		want []string
	}{
		{[]string{"inbox", "list", "--help"}, []string{"rastrata inbox list", "[--covered=false]", "--page-size=N"}},
		{[]string{"help", "inbox", "accept"}, []string{"rastrata inbox accept", "--proposer=NAME"}},
		{[]string{"import", "-h"}, []string{"rastrata import", "--dry-run=true"}},
		{[]string{"call", "inbox.list", "--help"}, []string{"rastrata call inbox.list", "rastrata schema inbox.list"}},
		{[]string{"inbox", "summary", "--help"}, []string{"runs the operation inbox.summary", "rastrata schema inbox.summary"}},
	} {
		var out bytes.Buffer
		runner := Runner{Input: strings.NewReader(""), Output: &out, Diagnostics: io.Discard}
		if exit := runner.Run(context.Background(), test.args); exit != 0 {
			t.Fatalf("%v: exit %d", test.args, exit)
		}
		for _, want := range test.want {
			if !strings.Contains(out.String(), want) {
				t.Errorf("%v does not say %q:\n%s", test.args, want, out.String())
			}
		}
		if strings.Contains(out.String(), "Application operations") || strings.Count(out.String(), "\n") > 12 {
			t.Errorf("%v printed the manual:\n%s", test.args, out.String())
		}
	}
	// Bare help prints the concise single-screen overview; `help all` prints the full operation catalog.
	for _, args := range [][]string{{}, {"--help"}, {"help"}, {"no", "such", "command", "--help"}} {
		var out bytes.Buffer
		runner := Runner{Input: strings.NewReader(""), Output: &out, Diagnostics: io.Discard}
		if exit := runner.Run(context.Background(), args); exit != 0 || !strings.Contains(out.String(), "GETTING STARTED") || strings.Contains(out.String(), "Application operations") {
			t.Errorf("%v: exit %d, expected concise overview without full op catalog:\n%s", args, exit, out.String())
		}
		if lines := strings.Count(out.String(), "\n"); lines > 42 {
			t.Errorf("%v: concise help should fit on one screen (got %d lines)", args, lines)
		}
		if strings.Contains(out.String(), "·") {
			t.Errorf("%v: help must not contain middle-dot separators", args)
		}
	}
	var full bytes.Buffer
	runner := Runner{Input: strings.NewReader(""), Output: &full, Diagnostics: io.Discard}
	if exit := runner.Run(context.Background(), []string{"help", "all"}); exit != 0 || !strings.Contains(full.String(), "Application operations") {
		t.Errorf("help all: exit %d, full catalog not printed", exit)
	}
}

func TestAnUnknownCommandInAGroupNamesTheGroupsCommands(t *testing.T) {
	var out bytes.Buffer
	runner := Runner{Input: strings.NewReader(""), Output: &out, Diagnostics: io.Discard}
	exit := runner.Run(context.Background(), []string{"inbox", "get", "it_1", "--request-dir", t.TempDir()})
	if exit != 2 || !json.Valid(out.Bytes()) {
		t.Fatalf("exit %d: %s", exit, out.String())
	}
	for _, want := range []string{"Unknown command or missing arguments; run rastrata help", "The inbox commands are:", "show", "accept", "post", "summary", "rastrata inbox "} {
		if !strings.Contains(out.String(), want) {
			t.Errorf("the message lacks %q: %s", want, out.String())
		}
	}
	// A word that is no group gets the plain message and no list.
	out.Reset()
	if exit := runner.Run(context.Background(), []string{"frobnicate", "--request-dir", t.TempDir()}); exit != 2 || strings.Contains(out.String(), "commands are:") {
		t.Errorf("exit %d: %s", exit, out.String())
	}
}

func TestBooleanFlagsNeverSwallowPositionalArgsAndShortFlagsWork(t *testing.T) {
	// --dry-run must NOT swallow positional item ID it_123.
	opts, err := parse([]string{"inbox", "post", "--dry-run", "it_123"})
	if err != nil {
		t.Fatalf("parse failed: %v", err)
	}
	if opts.Flags["dry-run"] != "true" || !slices.Equal(opts.Args, []string{"inbox", "post", "it_123"}) {
		t.Fatalf("--dry-run swallowed positional arg: flags=%v args=%v", opts.Flags, opts.Args)
	}

	// Backwards-compatible explicit true/false still consumed.
	opts, err = parse([]string{"import", "file.csv", "--account", "1000", "--dry-run", "true", "--enabled", "false"})
	if err != nil {
		t.Fatalf("parse explicit bool failed: %v", err)
	}
	if opts.Flags["dry-run"] != "true" || opts.Flags["enabled"] != "false" || !slices.Equal(opts.Args, []string{"import", "file.csv"}) {
		t.Fatalf("explicit true/false broken: flags=%v args=%v", opts.Flags, opts.Args)
	}

	// --no-browser -h must NOT swallow -h.
	opts, err = parse([]string{"login", "--no-browser", "-h"})
	if err != nil {
		t.Fatalf("parse --no-browser -h failed: %v", err)
	}
	if !opts.Help || opts.Flags["no-browser"] != "true" {
		t.Fatalf("--no-browser swallowed -h: help=%v flags=%v", opts.Help, opts.Flags)
	}

	// -- end-of-options separator cleanly stops option parsing.
	opts, err = parse([]string{"inbox", "show", "--", "--not-a-flag", "-h"})
	if err != nil {
		t.Fatalf("parse -- failed: %v", err)
	}
	if opts.Help || len(opts.Flags) != 0 || !slices.Equal(opts.Args, []string{"inbox", "show", "--not-a-flag", "-h"}) {
		t.Fatalf("-- separator broken: help=%v flags=%v args=%v", opts.Help, opts.Flags, opts.Args)
	}

	// Short options -w, -f, -q, --no-color, --verbose.
	opts, err = parse([]string{"accounts", "list", "-w", "acme", "-f", "text", "-q", "--no-color", "--verbose"})
	if err != nil {
		t.Fatalf("parse short flags failed: %v", err)
	}
	if opts.Workspace != "acme" || opts.Format != "text" || !opts.FormatGiven || !opts.Quiet || !opts.NoColor || !opts.Verbose {
		t.Fatalf("short flags broken: %+v", opts)
	}

	// --format --help must NEVER swallow --help as format value, and --bogus --help still shows help.
	for _, args := range [][]string{{"--format", "--help"}, {"inbox", "list", "--format", "--help"}, {"--bogus", "--help"}} {
		var out, diag bytes.Buffer
		exit := (Runner{Input: strings.NewReader(""), Output: &out, Diagnostics: &diag}).Run(context.Background(), args)
		if exit != 0 {
			t.Errorf("%v: expected exit 0 help, got %d out=%q diag=%q", args, exit, out.String(), diag.String())
		}
	}

	// -v / -V print version ONLY when no subcommand is given; `inbox list -v` sets Verbose without hijacking.
	for _, args := range [][]string{{"-v"}, {"-V"}, {"--version"}} {
		o, err := parse(args)
		if err != nil || !o.Version {
			t.Errorf("%v: expected Version=true, got err=%v opts=%+v", args, err, o)
		}
	}
	subV, err := parse([]string{"inbox", "list", "-v"})
	if err != nil || subV.Version || !subV.Verbose || !slices.Equal(subV.Args, []string{"inbox", "list"}) {
		t.Fatalf("inbox list -v should set Verbose without hijacking Version: err=%v opts=%+v", err, subV)
	}
}

func TestThreeWordCommandLookupAndXeroMappingSet(t *testing.T) {
	var out bytes.Buffer
	runner := Runner{Input: strings.NewReader(""), Output: &out, Diagnostics: io.Discard}
	if exit := runner.Run(context.Background(), []string{"xero", "mapping", "set", "--help"}); exit != 0 {
		t.Fatalf("xero mapping set --help: exit %d", exit)
	}
	if !strings.Contains(out.String(), "rastrata xero mapping set") || !strings.Contains(out.String(), "--map") {
		t.Fatalf("xero mapping set --help output wrong:\n%s", out.String())
	}

	var gotPath string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotPath = r.URL.Path
		var req api.Request
		_ = json.NewDecoder(r.Body).Decode(&req)
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"version":     api.Version,
			"bookId":      "local-book",
			"ok":          true,
			"operationId": req.OperationID,
			"data": map[string]any{
				"updated": 1,
				"cleared": 0,
				"status": map[string]any{
					"chart":      map[string]any{"imported": false, "total": 0, "mapped": 0, "skipped": 0, "unmapped": 0},
					"reconciled": map[string]any{"accounts": []any{}},
					"gaps":       map[string]any{"open": 0, "closed": 0},
				},
			},
		})
	}))
	t.Cleanup(srv.Close)

	out.Reset()
	exit := runner.Run(context.Background(), []string{"xero", "mapping", "set", "--map", "400=6010", "--endpoint", srv.URL, "--request-dir", t.TempDir()})
	if gotPath != "/v1/xero.mapping.set" {
		t.Fatalf("expected dispatch to /v1/xero.mapping.set (exit=%d), got path=%q out=%s", exit, gotPath, out.String())
	}
}

func TestGroupHelpBuiltinsHelpAllAliasAndTypoSuggestions(t *testing.T) {
	runner := func(args ...string) (int, string) {
		var out bytes.Buffer
		exit := (Runner{Input: strings.NewReader(""), Output: &out, Diagnostics: io.Discard}).Run(context.Background(), args)
		return exit, out.String()
	}

	// Group help works via both `<group> --help` and `help <group>`.
	for _, group := range []string{"inbox", "accounts", "book", "rules", "reconcile", "reports", "payees", "tax", "agent", "plugin", "stripe", "xero", "periods", "drafts", "journal", "entries", "operations"} {
		for _, args := range [][]string{{group, "--help"}, {"help", group}} {
			exit, out := runner(args...)
			if exit != 0 || !strings.Contains(out, "RASTRATA "+strings.ToUpper(group)) || !strings.Contains(out, "COMMANDS") {
				t.Errorf("%v: exit=%d missing group help:\n%s", args, exit, out)
			}
		}
	}
	// `rastrata payees --help` must NOT contain a self-referential loop.
	if _, out := runner("payees", "--help"); strings.Contains(out, "see rastrata help payees") {
		t.Fatalf("payees --help still contains self-referential loop:\n%s", out)
	}

	// `rastrata help --all` works identically to `rastrata help all`.
	exitAll, outAll := runner("help", "all")
	exitFlagAll, outFlagAll := runner("help", "--all")
	if exitAll != 0 || exitFlagAll != 0 || outAll != outFlagAll {
		t.Fatalf("help --all mismatch: exitAll=%d exitFlagAll=%d", exitAll, exitFlagAll)
	}

	// Built-in commands all have crisp --help pages.
	for _, name := range []string{"tui", "schema", "version", "call", "completion", "login", "logout", "status", "whoami", "open"} {
		exit, out := runner(name, "--help")
		if exit != 0 || !strings.Contains(out, "rastrata "+name) || !strings.Contains(out, "USAGE") {
			t.Errorf("%s --help: exit=%d missing crisp built-in help:\n%s", name, exit, out)
		}
	}

	// Typo suggestions ("Did you mean...?").
	if exit, out := runner("inbx", "--request-dir", t.TempDir()); exit != 2 || !strings.Contains(out, `Did you mean \"rastrata inbox\"`) {
		t.Errorf("typo suggestion for top-level command failed: exit=%d out=%s", exit, out)
	}
	if exit, out := runner("inbox", "lst", "--request-dir", t.TempDir()); exit != 2 || !strings.Contains(out, `Did you mean \"rastrata inbox list\"`) {
		t.Errorf("typo suggestion for subcommand failed: exit=%d out=%s", exit, out)
	}
}

func TestTUIOpensCleanlyWithZeroConnectionsAndWiresReloadClient(t *testing.T) {
	t.Setenv("RASTRATA_CONFIG_DIR", filepath.Join(t.TempDir(), "empty-config"))
	t.Setenv("RASTRATA_TOKEN", "")
	t.Setenv("RASTRATA_OWNER_KEY_FILE", "")
	t.Setenv("RASTRATA_API_URL", "")
	commandLineOnly(t)

	var gotClient *api.Client
	var gotOpts TUIRunOptions
	r := Runner{
		Input:       strings.NewReader(""),
		Output:      io.Discard,
		Diagnostics: io.Discard,
		TUIWithOptions: func(c *api.Client, opts TUIRunOptions) error {
			gotClient = c
			gotOpts = opts
			return nil
		},
	}
	if exit := r.Run(context.Background(), []string{"tui", "--request-dir", t.TempDir()}); exit != 0 {
		t.Fatalf("tui with 0 connections should open cleanly, got exit %d", exit)
	}
	if gotClient == nil || gotClient.Credential != "" || gotOpts.ReloadClient == nil {
		t.Fatalf("expected non-nil empty-credential client and ReloadClient hook: client=%+v opts=%+v", gotClient, gotOpts)
	}
	reloaded, err := gotOpts.ReloadClient()
	if err != nil || reloaded == nil {
		t.Fatalf("ReloadClient failed: %v", err)
	}
}
