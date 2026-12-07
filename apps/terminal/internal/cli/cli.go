package cli

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"github.com/charmbracelet/x/term"

	"github.com/Gant-Street/rastrata/apps/terminal/internal/api"
	"github.com/Gant-Street/rastrata/apps/terminal/internal/buildinfo"
)

type Options struct {
	Endpoint, BookID, Directory, Input, OperationID, Format, AsOf, Revision string
	// Workspace selects a connected business by alias, slug, ID or name (--workspace, -w or RASTRATA_WORKSPACE).
	Workspace string
	// WorkspaceID is populated when a named/folder connection resolves to a hosted business.
	WorkspaceID string
	// BusinessName is populated when a connection resolves to a named business.
	BusinessName string
	// FormatGiven is true when --format, -f or --json was written, since json is also the default.
	FormatGiven bool
	// EndpointGiven is true when the person named the service, with RASTRATA_API_URL or --endpoint: a folder's connection (rastrata connect) is then used only if it is to that address.
	EndpointGiven bool
	NoColor       bool
	Verbose       bool
	Quiet         bool
	Help          bool
	Version       bool
	Args          []string
	// Flags holds options only a registered command understands (see commands.go), as written:
	// "--account" maps to "account".
	Flags map[string]string
}

// TUIRunOptions carries optional host callbacks when starting the interactive terminal ledger.
type TUIRunOptions struct {
	ReloadClient  func() (*api.Client, error)
	BusinessName  string
	NoColor       bool
	NoConnections bool
}

type Runner struct {
	Input               io.Reader
	Output, Diagnostics io.Writer
	TUI                 func(*api.Client) error
	TUIWithOptions      func(*api.Client, TUIRunOptions) error
}

var builtinOptions = map[string]bool{
	"--endpoint": true, "--book": true, "--workspace": true, "--request-dir": true, "--input": true,
	"--operation-id": true, "--format": true, "--as-of": true, "--revision": true,
}

// booleanFlags lists switch flags that never swallow a following positional argument or flag
// when written without "=". Explicit "--flag true" / "--flag false" and "--flag=value" still work.
var booleanFlags = map[string]bool{
	"dry-run":              true,
	"allow-duplicate":      true,
	"disabled":             true,
	"review":               true,
	"commit":               true,
	"no-browser":           true,
	"brief":                true,
	"replace":              true,
	"all":                  true,
	"reset":                true,
	"force":                true,
	"check":                true,
	"once":                 true,
	"books":                true,
	"topics":               true,
	"deleted":              true,
	"usage":                true,
	"include-retired":      true,
	"include-profit-loss":  true,
	"balances-only":        true,
	"by-month":             true,
	"record":               true,
	"accept-suggestions":   true,
	"mcp":                  true,
	"no-color":             true,
	"verbose":              true,
	"quiet":                true,
	"help":                 true,
	"test-mode":            true,
	"enabled":              true,
	"retired":              true,
	"show-account-numbers": true,
	// Additional switches used across CLI lanes:
	"live":              true,
	"active":            true,
	"yes":               true,
	"follow":            true,
	"stdio":             true,
	"print":             true,
	"no-start":          true,
	"allow-downgrade":   true,
	"no-manifest":       true,
	"quick":             true,
	"clear-policies":    true,
	"setup":             true,
	"import":            true,
	"fresh":             true,
	"gaps-only":         true,
	"none":              true,
	"exclude":           true,
	"catch-up":          true,
	"skip-invalid-rows": true,
	"ignore-ids":        true,
	"flip-balance":      true,
	"covered":           true,
	"has-proposal":      true,
	"daily":             true,
	"skip-unreadable":   true,
	"purge":             true,
}

func isShortFlagToken(arg string) bool {
	return arg == "-h" || arg == "-v" || arg == "-V" || arg == "-q" ||
		arg == "-y" || arg == "-n" ||
		arg == "-w" || arg == "-f" ||
		strings.HasPrefix(arg, "-w=") || strings.HasPrefix(arg, "-f=")
}

func parseBoolToken(raw string) (bool, bool) {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "true", "1", "yes":
		return true, true
	case "false", "0", "no":
		return false, true
	default:
		return false, false
	}
}

func defaults() Options {
	directory, _ := os.UserCacheDir()
	endpoint := os.Getenv("RASTRATA_API_URL")
	if endpoint == "" {
		endpoint = defaultEndpoint()
	}
	book := os.Getenv("RASTRATA_BOOK_ID")
	if book == "" {
		book = "local-book"
	}
	requests := os.Getenv("RASTRATA_REQUEST_DIR")
	if requests == "" {
		requests = filepath.Join(directory, "rastrata", "requests")
	}
	return Options{
		Endpoint:      endpoint,
		EndpointGiven: os.Getenv("RASTRATA_API_URL") != "",
		BookID:        book,
		Workspace:     strings.TrimSpace(os.Getenv("RASTRATA_WORKSPACE")),
		Directory:     requests,
		Format:        "json",
	}
}

func tokenCacheDirFor(directory string) string {
	if directory == "" {
		return ""
	}
	if filepath.Base(directory) == "requests" {
		return filepath.Join(filepath.Dir(directory), "tokens")
	}
	return filepath.Join(directory, ".tokens")
}

func parse(args []string) (Options, error) {
	options := defaults()
	options.Flags = map[string]string{}
	var firstErr error
	recordErr := func(err error) {
		if firstErr == nil {
			firstErr = err
		}
	}
	sawShortV := false
	sawShortCapV := false

	for i := 0; i < len(args); i++ {
		arg := args[i]
		if arg == "--" {
			options.Args = append(options.Args, args[i+1:]...)
			break
		}
		if arg == "--json" {
			options.Format = "json"
			options.FormatGiven = true
			continue
		}
		if arg == "--help" || arg == "-h" {
			options.Help = true
			continue
		}
		if arg == "-v" {
			sawShortV = true
			continue
		}
		if arg == "-V" {
			sawShortCapV = true
			continue
		}
		if arg == "-q" {
			options.Quiet = true
			continue
		}
		if arg == "-y" {
			arg = "--yes"
		} else if arg == "-n" {
			arg = "--dry-run"
		}

		// Map short valued options -w / -f to --workspace / --format.
		if arg == "-w" || strings.HasPrefix(arg, "-w=") {
			arg = "--workspace" + strings.TrimPrefix(arg, "-w")
		} else if arg == "-f" || strings.HasPrefix(arg, "-f=") {
			arg = "--format" + strings.TrimPrefix(arg, "-f")
		}

		if !strings.HasPrefix(arg, "--") {
			options.Args = append(options.Args, arg)
			continue
		}
		key, value, has := strings.Cut(arg, "=")

		// Global boolean switches stored directly on Options so every command accepts them.
		switch key {
		case "--no-color", "--verbose", "--quiet":
			enabled := true
			if has {
				parsed, ok := parseBoolToken(value)
				if !ok {
					recordErr(fmt.Errorf("%s must be true or false", key))
					continue
				}
				enabled = parsed
			} else if i+1 < len(args) && (args[i+1] == "true" || args[i+1] == "false") {
				i++
				enabled = args[i] == "true"
			}
			switch key {
			case "--no-color":
				options.NoColor = enabled
			case "--verbose":
				options.Verbose = enabled
			case "--quiet":
				options.Quiet = enabled
			}
			continue
		case "--version":
			if !has && len(options.Args) == 0 {
				options.Version = true
				continue
			}
		}

		if !builtinOptions[key] {
			name := strings.TrimPrefix(key, "--")
			if !has {
				value = "true"
				if booleanFlags[name] {
					if i+1 < len(args) && (args[i+1] == "true" || args[i+1] == "false") {
						i++
						value = args[i]
					}
				} else if i+1 < len(args) && !strings.HasPrefix(args[i+1], "--") && !isShortFlagToken(args[i+1]) {
					i++
					value = args[i]
				}
			}
			options.Flags[name] = value
			continue
		}

		if !has {
			if i+1 >= len(args) || args[i+1] == "--help" || args[i+1] == "-h" || strings.HasPrefix(args[i+1], "--") || isShortFlagToken(args[i+1]) {
				recordErr(fmt.Errorf("missing value for %s", key))
				continue
			}
			i++
			value = args[i]
		}
		switch key {
		case "--endpoint":
			options.Endpoint = value
			options.EndpointGiven = true
		case "--book":
			options.BookID = value
		case "--workspace":
			options.Workspace = strings.TrimSpace(value)
		case "--request-dir":
			options.Directory = value
		case "--input":
			options.Input = value
		case "--operation-id":
			options.OperationID = value
		case "--format":
			options.Format = value
			options.FormatGiven = true
		case "--as-of":
			options.AsOf = value
		case "--revision":
			options.Revision = value
		}
	}

	if sawShortV {
		if len(options.Args) == 0 {
			options.Version = true
		} else {
			options.Verbose = true
		}
	}
	if sawShortCapV {
		if len(options.Args) == 0 {
			options.Version = true
		} else {
			recordErr(errors.New("unknown option -V"))
		}
	}

	if options.Help {
		return options, nil
	}
	if firstErr != nil {
		return options, firstErr
	}
	if options.Format != "json" && options.Format != "csv" && options.Format != "text" {
		return options, errors.New("format must be json, text or csv")
	}
	return options, nil
}

func writerFD(w io.Writer) (uintptr, bool) {
	if w == nil {
		return 0, false
	}
	if f, ok := w.(*os.File); ok {
		return f.Fd(), true
	}
	if fdWriter, ok := w.(interface{ Fd() uintptr }); ok {
		return fdWriter.Fd(), true
	}
	return 0, false
}

func isTerminal(w io.Writer) bool {
	fd, ok := writerFD(w)
	if !ok {
		return false
	}
	return term.IsTerminal(fd)
}

func effectiveFormat(out io.Writer, o Options) string {
	if o.FormatGiven {
		return o.Format
	}
	if isTerminal(out) {
		return "text"
	}
	return "json"
}

// wantsText reports whether output should be formatted for a human reader:
// explicit --format text, or stdout is an interactive terminal without --json/--format.
func (r Runner) wantsText(o Options) bool {
	return effectiveFormat(r.Output, o) == "text"
}

func (r Runner) announceRetained(o Options, operationID, operation string) {
	if o.Quiet {
		return
	}
	if r.wantsText(o) && !o.Verbose {
		return
	}
	fmt.Fprintf(r.Diagnostics, "Retaining %s for %s; use operations requests or operations resume after interruption.\n", operationID, operation)
}

func errorActionHint(code, message string) string {
	lower := strings.ToLower(message)
	switch code {
	case "authentication_required", "token_revoked", "token_expired", "token_invalid":
		if !strings.Contains(lower, "rastrata login") {
			return "Run rastrata login"
		}
	case "not_connected":
		if !strings.Contains(lower, "rastrata login") {
			return "Run rastrata login or rastrata connect CODE"
		}
	case "book_not_configured":
		if !strings.Contains(lower, "rastrata setup") {
			return `Run rastrata setup --name "Your Business" --template sole-proprietor`
		}
	case "permission_denied", "forbidden":
		return "Check your token permissions with rastrata agent status"
	case "connection_failed", "service_unavailable":
		return "Check connectivity and active connection with rastrata doctor"
	case "period_closed", "fiscal_period_admission":
		return "Inspect closed periods with rastrata periods list"
	case "operation_unresolved":
		return "Check retained operations with rastrata operations requests or rastrata operations status ID"
	case "draft_version_conflict", "reconcile_version_conflict":
		return "Read the latest version first, then retry with the updated --version"
	case "workspace_read_only":
		if !strings.Contains(lower, "settings/billing") {
			return "Subscribe at " + hostedEndpoint + "/settings/billing"
		}
	}
	return ""
}

func (r Runner) writeDiagnosticError(o Options, code, message string, details ...api.FieldError) {
	if r.Diagnostics == nil {
		return
	}
	hint := errorActionHint(code, message)
	if shouldStyle(r.Diagnostics, o) {
		t := newLedgerTheme(r.Diagnostics, o)
		_, _ = fmt.Fprintln(r.Diagnostics, t.red.Bold(true).Render("Error: ")+t.ink.Render(message))
		for _, d := range details {
			if d.Path != "" {
				_, _ = fmt.Fprintln(r.Diagnostics, "  "+t.label.Render(d.Path+": ")+t.value.Render(d.Message))
			} else if d.Message != "" {
				_, _ = fmt.Fprintln(r.Diagnostics, "  "+t.value.Render(d.Message))
			}
		}
		if hint != "" {
			_, _ = fmt.Fprintln(r.Diagnostics, t.muted.Render("Hint: "+hint))
		}
		return
	}
	fmt.Fprintln(r.Diagnostics, message)
	for _, d := range details {
		if d.Path != "" {
			fmt.Fprintf(r.Diagnostics, "  %s: %s\n", d.Path, d.Message)
		} else if d.Message != "" {
			fmt.Fprintf(r.Diagnostics, "  %s\n", d.Message)
		}
	}
	if hint != "" {
		fmt.Fprintln(r.Diagnostics, "Hint: "+hint)
	}
}

func (r Runner) localError(options Options, code, message string, exit int) int {
	if effectiveFormat(r.Output, options) != "text" {
		response := api.Response{Version: api.Version, BookID: options.BookID, OperationID: options.OperationID, Error: &api.Failure{Code: code, Message: message, Details: []api.FieldError{}, Retryable: false}}
		_ = json.NewEncoder(r.Output).Encode(response)
	}
	r.writeDiagnosticError(options, code, message)
	return exit
}

func (r Runner) localNotInPackage(options Options, name string) int {
	return r.localError(
		options,
		"not_in_this_package",
		"rastrata "+name+" is not part of the command line on its own, which has no service on this computer. Your books are in your business at "+hostedEndpoint+"/; rastrata agent status says who your token is and what it may do.",
		2,
	)
}

func isLocalOnlyGroup(name string) bool {
	return name == "backup" || name == "tokens" || name == "bankfeed"
}

// localTargetName reports whether words refer to a command, alias, or group that only exists
// on a local self-hosted service (excluded from Edition=cli).
func localTargetName(words []string) (string, bool) {
	if len(words) == 0 {
		return "", false
	}
	if cmd, registered := lookupCommand(words); registered && cmd.Local {
		return cmd.Name, true
	}
	joined := strings.Join(words, " ")
	if alias, exists := aliases[joined]; exists && alias.Local {
		return joined, true
	}
	if len(words) >= 2 {
		two := words[0] + " " + words[1]
		if alias, exists := aliases[two]; exists && alias.Local {
			return two, true
		}
	}
	if isLocalOnlyGroup(words[0]) {
		return joined, true
	}
	return "", false
}

func (r Runner) Run(ctx context.Context, args []string) int {
	options, err := parse(args)
	if err != nil {
		return r.localError(options, "usage_error", err.Error(), 2)
	}
	if options.Version || (len(options.Args) == 0 && len(options.Flags) == 1 && options.Flags["version"] == "true") {
		return r.writeVersion(options)
	}
	if (len(options.Args) == 2 && options.Args[0] == "help" && options.Args[1] == "all") ||
		(len(options.Args) == 1 && options.Args[0] == "help" && options.Flags["all"] == "true") {
		return r.helpAll(options)
	}
	if options.Help || (len(options.Args) > 0 && options.Args[0] == "help") {
		words := options.Args
		if len(words) > 0 && words[0] == "help" {
			words = words[1:]
		}
		if buildinfo.CommandLineOnly() {
			if localName, isLocal := localTargetName(words); isLocal {
				return r.localNotInPackage(options, localName)
			}
		}
		if len(words) > 0 {
			if exit, shown := r.commandHelp(options); shown {
				return exit
			}
		}
		return r.help(options)
	}
	if len(options.Flags) > 0 && firstArg(options) != "schema" {
		if _, registered := lookupCommand(options.Args); !registered {
			names := make([]string, 0, len(options.Flags))
			for name := range options.Flags {
				names = append(names, name)
			}
			sort.Strings(names)
			return r.localError(options, "usage_error", unknownFlagMessage(names[0], options.Args), 2)
		}
	}
	stopUpdateCheck := startBackgroundUpdateCheck(ctx, r, options)
	defer stopUpdateCheck()
	defer maybePrintUpdateNotice(r, options)
	if len(options.Args) == 0 {
		return r.help(options)
	}
	if options.Args[0] == "version" {
		return r.writeVersion(options)
	}
	if options.Args[0] == "schema" {
		return r.schemaCommand(ctx, options)
	}
	if buildinfo.CommandLineOnly() {
		if localName, isLocal := localTargetName(options.Args); isLocal {
			return r.localNotInPackage(options, localName)
		}
	}
	// Bare group on an interactive TTY prints that group's Swiss-ledger help page.
	if len(options.Args) == 1 && len(options.Flags) == 0 && isTerminal(r.Output) {
		group := options.Args[0]
		if _, isOneWord := commands[group]; (!isOneWord || group == "reports") && isVisibleGroup(group) {
			theme := newLedgerTheme(r.Output, options)
			if rendered, ok := renderGroupHelp(theme, group); ok {
				writeStyled(r.Output, theme, rendered)
				return 0
			}
		}
	}
	if command, registered := lookupCommand(options.Args); registered && command.Offline {
		return command.Run(r, ctx, options, nil)
	}
	if options.Args[0] == "tui" {
		return r.runTUI(options)
	}
	// An agent token (RASTRATA_TOKEN) or the owner key file (RASTRATA_OWNER_KEY_FILE), if either is
	// set; the token wins. Otherwise what `rastrata connect` kept for this folder, which also says where the
	// books are (commands_connect.go). The credential is sent to the service it is for and nowhere else: an owner key
	// or a token made on this computer only to this computer, and the key of a hosted business's agent
	// only to the hosted service, which exchanges it for a short-lived token (api/exchange.go).
	client, err := buildClient(&options)
	if err != nil {
		return r.localError(options, "usage_error", err.Error(), 2)
	}
	if command, registered := lookupCommand(options.Args); registered {
		return command.Run(r, ctx, options, client)
	}
	if len(options.Args) > 1 && options.Args[0] == "operations" {
		switch options.Args[1] {
		case "resume":
			if len(options.Args) != 3 {
				return r.localError(options, "usage_error", "Use operations resume OPERATION_ID", 2)
			}
			response, err := client.Resume(ctx, options.Args[2])
			return r.result(options, response, err, "")
		case "requests":
			if len(options.Args) != 2 {
				return r.localError(options, "usage_error", "Use operations requests", 2)
			}
			records, err := client.Journal.ListForWorkspace(client.Endpoint, client.BookID, client.WorkspaceID)
			if err != nil {
				return r.localError(options, "request_journal_unavailable", err.Error(), 4)
			}
			data, _ := json.Marshal(records)
			return r.result(options, api.Response{Version: api.Version, BookID: client.BookID, OK: true, Data: data}, nil, "")
		}
	}
	operation, seed, statement, err := resolve(options)
	if err != nil {
		return r.localError(options, "usage_error", err.Error(), 2)
	}
	input := seed
	if options.Input != "" {
		reader := r.Input
		if options.Input != "-" {
			file, err := os.Open(options.Input)
			if err != nil {
				return r.localError(options, "input_unavailable", err.Error(), 2)
			}
			defer file.Close()
			reader = file
		}
		raw, err := io.ReadAll(io.LimitReader(reader, 131073))
		if err != nil || len(raw) > 131072 {
			return r.localError(options, "invalid_input", "Input is unreadable or exceeds 128 KiB", 2)
		}
		var decoded map[string]json.RawMessage
		if err := json.Unmarshal(raw, &decoded); err != nil || decoded == nil {
			return r.localError(options, "invalid_input", "Input must be one JSON object", 2)
		}
		for key, value := range decoded {
			input[key] = value
		}
	}
	if strings.HasPrefix(operation, "reports.") {
		if options.AsOf != "" {
			input["asOf"] = options.AsOf
		}
		if options.Revision != "" {
			input["revision"] = options.Revision
		}
	}
	if options.Format == "csv" {
		return r.localError(options, "usage_error", reportsCSVHint, 2)
	}
	definition, _ := api.FindOperation(operation)
	if definition.Writes && operation != "operations.commit" && options.OperationID == "" {
		options.OperationID = api.NewOperationID()
	}
	if definition.Writes {
		r.announceRetained(options, options.OperationID, operation)
	}
	response, err := client.Call(ctx, operation, input, options.OperationID)
	return r.result(options, response, err, statement)
}

func buildClient(o *Options) (*api.Client, error) {
	credential, _, err := credentialFor(o)
	if err != nil {
		return nil, err
	}
	client, err := api.New(o.Endpoint, o.BookID, o.Directory)
	if err != nil {
		return nil, err
	}
	client.Credential = credential
	client.WorkspaceID = o.WorkspaceID
	client.TokenCacheDir = tokenCacheDirFor(o.Directory)
	return client, nil
}

func (r Runner) runTUI(options Options) int {
	if len(options.Args) != 1 || options.Input != "" {
		return r.localError(options, "usage_error", "tui takes only connection options", 2)
	}
	if r.TUIWithOptions == nil && r.TUI == nil {
		return r.localError(options, "tui_unavailable", "Interactive presentation is unavailable in this runner", 2)
	}
	base := options
	noConnections := false
	client, err := buildClient(&options)
	if err != nil {
		// If no business is explicitly requested and no connections exist, still open the TUI
		// with an empty credential so it can show its Connect to Rastrata onboarding screen.
		if options.Workspace == "" {
			conns, loadErr := api.LoadConnections(os.Getenv)
			if loadErr == nil && len(conns) == 0 {
				fallback, newErr := api.New(options.Endpoint, options.BookID, options.Directory)
				if newErr == nil {
					fallback.TokenCacheDir = tokenCacheDirFor(options.Directory)
					client = fallback
					noConnections = true
					err = nil
				}
			}
		}
		if err != nil {
			return r.localError(options, "usage_error", err.Error(), 2)
		}
	}
	if r.TUIWithOptions != nil {
		tuiOpts := TUIRunOptions{
			BusinessName:  options.BusinessName,
			NoColor:       options.NoColor,
			NoConnections: noConnections,
			ReloadClient: func() (*api.Client, error) {
				fresh := base
				return buildClient(&fresh)
			},
		}
		if err := r.TUIWithOptions(client, tuiOpts); err != nil {
			return r.localError(options, "tui_unavailable", err.Error(), 2)
		}
		return 0
	}
	if err := r.TUI(client); err != nil {
		return r.localError(options, "tui_unavailable", err.Error(), 2)
	}
	return 0
}

var aliases = map[string]Alias{
	"context":                 {Operation: "book.get"},
	"book get":                {Operation: "book.get"},
	"book setup":              {Operation: "book.setup", Local: true},
	"book configure":          {Operation: "book.configure"},
	"capabilities":            {Operation: "capabilities.get"},
	"accounts list":           {Operation: "accounts.list"},
	"accounts export":         {Operation: "accounts.export"},
	"accounts prepare-create": {Operation: "accounts.prepareCreate"},
	"accounts prepare-change": {Operation: "accounts.prepareChange"},
	"accounts prepare-reopen": {Operation: "accounts.prepareReopen"},
	"sources list":            {Operation: "sources.list"},
	"drafts list":             {Operation: "drafts.list"},
	"drafts create":           {Operation: "drafts.create"},
	"drafts save":             {Operation: "drafts.save"},
	"drafts recover":          {Operation: "drafts.recover"},
	"drafts discard":          {Operation: "drafts.discard"},
	"journal list":            {Operation: "journal.list"},
	"journal post":            {Operation: "journal.post"},
	"journal prepare":         {Operation: "journal.prepare"},
	"journal prepare-reverse": {Operation: "journal.prepareReverse"},
	"members list":            {Operation: "members.list"},
	"periods list":            {Operation: "periods.list"},
	"periods prepare":         {Operation: "periods.prepare"},
	"operations commit":       {Operation: "operations.commit"},
}

func resolve(o Options) (string, map[string]any, string, error) {
	args := o.Args
	input := map[string]any{}
	if args[0] == "call" {
		if len(args) != 2 {
			return "", nil, "", errors.New("Use call OPERATION --input FILE (or - for stdin)")
		}
		if _, exists := api.FindOperation(args[1]); !exists {
			return "", nil, "", errors.New("Unknown operation; see help")
		}
		return args[1], input, "", nil
	}
	key := strings.Join(args, " ")
	if alias, exists := aliases[key]; exists {
		return alias.Operation, input, "", nil
	}
	if len(args) == 3 && (args[0] == "drafts" || args[0] == "journal" || args[0] == "sources") && args[1] == "get" {
		field, operation := "draftId", "drafts.get"
		if args[0] == "journal" {
			field, operation = "journalId", "journal.get"
		}
		if args[0] == "sources" {
			field, operation = "sourceId", "sources.get"
		}
		input[field] = args[2]
		return operation, input, "", nil
	}
	if len(args) == 3 && args[0] == "operations" && args[1] == "status" {
		input["operationId"] = args[2]
		return "operations.get", input, "", nil
	}
	if len(args) == 4 && args[0] == "operations" && args[1] == "commit" {
		input["planId"] = args[2]
		input["planHash"] = args[3]
		return "operations.commit", input, "", nil
	}
	return "", nil, "", unknownCommand(args)
}

func (r Runner) result(o Options, response api.Response, err error, statement string) int {
	if err != nil {
		var failure *api.Error
		if errors.As(err, &failure) {
			response = failure.Response
		} else {
			return r.localError(o, "client_error", err.Error(), 4)
		}
		if effectiveFormat(r.Output, o) != "text" {
			_ = json.NewEncoder(r.Output).Encode(response)
		}
		code := ""
		var details []api.FieldError
		if response.Error != nil {
			code = response.Error.Code
			details = response.Error.Details
		}
		r.writeDiagnosticError(o, code, err.Error(), details...)
		switch code {
		case "operation_unresolved":
			return 5
		case "response_invalid":
			if response.OperationID != "" {
				return 5
			}
			return 4
		case "connection_failed", "service_unavailable":
			return 4
		case "invalid_input", "invalid_operation_id", "request_too_large", "unknown_operation", "request_journal_conflict", "request_journal_unwritable":
			return 2
		default:
			return 3
		}
	}
	exit := 0
	var disposition struct {
		Disposition string `json:"disposition"`
		Valid       *bool  `json:"valid"`
	}
	_ = json.Unmarshal(response.Data, &disposition)
	if disposition.Disposition == "rejected" || disposition.Disposition == "unresolved" || (disposition.Valid != nil && !*disposition.Valid) {
		exit = 3
	}
	if disposition.Disposition == "unresolved" {
		exit = 5
	}
	if o.Format == "csv" {
		return r.localError(o, "usage_error", reportsCSVHint, 2)
	}
	if statement != "" {
		response.Data = reportsNarrow(response.Data, statement)
	}
	if r.wantsText(o) {
		theme := newLedgerTheme(r.Output, o)
		writeStyled(r.Output, theme, renderTextResult(theme, o, response.Data, statement))
	} else {
		_ = json.NewEncoder(r.Output).Encode(response)
	}
	return exit
}

func (r Runner) writeVersion(o Options) int {
	if o.FormatGiven && o.Format == "json" {
		_ = json.NewEncoder(r.Output).Encode(map[string]string{
			"version":    buildinfo.Version,
			"apiVersion": api.Version,
		})
		return 0
	}
	fmt.Fprintln(r.Output, "rastrata "+buildinfo.Version+" ("+api.Version+")")
	return 0
}

func (r Runner) schema(o Options) int {
	if len(o.Args) == 1 {
		_, err := r.Output.Write(append(api.SchemaJSON, '\n'))
		if err != nil {
			return 4
		}
		return 0
	}
	if len(o.Args) != 2 {
		return r.localError(o, "usage_error", "Use schema [OPERATION]", 2)
	}
	operation, exists := api.FindOperation(o.Args[1])
	if !exists {
		return r.localError(o, "unknown_operation", "Operation is not in the catalog", 2)
	}
	var contract map[string]json.RawMessage
	_ = json.Unmarshal(api.SchemaJSON, &contract)
	_ = json.NewEncoder(r.Output).Encode(map[string]any{"version": api.Version, "operation": operation, "stability": api.Stability(operation.Name), "$defs": contract["$defs"]})
	return 0
}

func (r Runner) help(o Options) int {
	theme := newLedgerTheme(r.Output, o)
	writeStyled(r.Output, theme, renderConciseHelp(theme, o))
	return 0
}

func (r Runner) helpAll(o Options) int {
	theme := newLedgerTheme(r.Output, o)
	writeStyled(r.Output, theme, renderHelpAll(theme, o))
	return 0
}

// operationLine is one line of the operation list in help. A deprecated operation says so first.
func operationLine(operation api.Operation, mode, stability string) string {
	description := operation.Description
	if operation.Deprecated != "" {
		description = "Deprecated: " + operation.Deprecated + " " + description
	}
	return fmt.Sprintf("  %-26s %-5s %-9s %-7s %s", operation.Name, mode, operation.Permission, stability, description)
}
