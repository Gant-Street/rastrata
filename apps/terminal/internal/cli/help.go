package cli

import (
	"errors"
	"fmt"
	"sort"
	"strings"

	"github.com/charmbracelet/x/ansi"

	"github.com/Gant-Street/rastrata/apps/terminal/internal/api"
	"github.com/Gant-Street/rastrata/apps/terminal/internal/buildinfo"
)

type groupHelpSpec struct {
	Summary  string
	Local    bool
	Extra    [][2]string // extra subcommands not registered directly (e.g. reports statements, get ID)
	Options  [][2]string
	Examples []string
}

var groupSpecs = map[string]groupHelpSpec{
	"inbox": {
		Summary: "Review, categorize, and post imported bank and card transactions.",
		Options: [][2]string{
			{"--status LIST", "Filter by status (new, proposed, drafted, posted, excluded)"},
			{"--from / --to DATE", "Limit to a YYYY-MM-DD date range"},
			{"--dry-run", "Preview mutations without committing"},
			{"--format FMT", "Output format: text, json, csv"},
		},
		Examples: []string{
			"rastrata inbox summary",
			"rastrata inbox list --status new,proposed",
		},
	},
	"accounts": {
		Summary: "Inspect, create, update, and tag your chart of accounts.",
		Options: [][2]string{
			{"--input FILE|-", "JSON input for prepare-create, prepare-change, or prepare-reopen"},
			{"--format FMT", "Output format: text or json"},
		},
		Examples: []string{
			"rastrata accounts list",
			"rastrata accounts tag 6100 --tax-line scheduleC.office",
		},
	},
	"book": {
		Summary: "View or update business setup, accounting basis, and preferences.",
		Options: [][2]string{
			{"--workspace SLUG", "Select a connected business"},
			{"--format FMT", "Output format: text or json"},
		},
		Examples: []string{
			"rastrata book get",
			`rastrata book update --name "Acme LLC" --accept post`,
		},
	},
	"rules": {
		Summary: "Create, test, and prioritize transaction categorization rules.",
		Options: [][2]string{
			{"--usage", "Include match and decision counts in rules list"},
			{"--version N", "Expected rule revision for safe edits"},
		},
		Examples: []string{
			"rastrata rules list --usage",
			`rastrata rules create --name "GitHub" --contains github --direction out --category 6100`,
		},
	},
	"reconcile": {
		Summary: "Reconcile bank and card accounts against statements to $0.00.",
		Options: [][2]string{
			{"--account ID", "Account to start or filter reconciliations"},
			{"--version N", "Draft version when updating a reconciliation"},
		},
		Examples: []string{
			"rastrata reconcile status",
			"rastrata reconcile start --account 1000 --date 2026-03-31 --balance 12450.50",
		},
	},
	"reports": {
		Summary: "Generate financial statements, cash flow, general ledger, and variance reports.",
		Extra: [][2]string{
			{"all", "Profit & loss, balance sheet, and trial balance together"},
			{"profit-loss", "Income and expenses for a period"},
			{"balance-sheet", "Assets, liabilities, and equity as of a date"},
			{"trial-balance", "Debit and credit totals for every account"},
			{"cash-flow", "Operating, investing, and financing cash flows"},
			{"general-ledger", "Posted entry lines with running balances"},
			{"calendar", "Fiscal years, periods, and close dates"},
			{"largest", "Largest expenses or income entries in a period"},
			{"variance", "Period-over-period account swings and unusual balances"},
		},
		Options: [][2]string{
			{"--as-of DATE", "Statement cutoff date (YYYY-MM-DD, required except calendar)"},
			{"--from DATE", "Start date for period statements"},
			{"--compare MODE", "Compare against previous-period or previous-year"},
			{"--format FMT", "Output format: text, json, or csv (for a single statement)"},
		},
		Examples: []string{
			"rastrata reports profit-loss --as-of 2026-03-31",
			"rastrata reports balance-sheet --as-of 2026-03-31 --format csv",
		},
	},
	"payees": {
		Summary: "Manage payees, bank-text matching words, and money-by-payee totals.",
		Extra: [][2]string{
			{"list", "List payees (default when running bare rastrata payees)"},
		},
		Options: [][2]string{
			{"--as-of DATE", "Cutoff date for totals, show, and test"},
			{"--include-retired", "Include retired payees when listing"},
			{"--format FMT", "Output format: text, json, or csv"},
		},
		Examples: []string{
			"rastrata payees",
			"rastrata payees totals --as-of 2026-03-31 --direction spent",
		},
	},
	"tax": {
		Summary: "Tax worksheets, readiness checks, 1099 vendors, sales tax, and CPA packets.",
		Options: [][2]string{
			{"--year YYYY", "Four-digit tax year (required)"},
			{"--form ID", "Tax form: scheduleC, form1120S, or form1065"},
			{"--format FMT", "Output format: text, json, or csv"},
		},
		Examples: []string{
			"rastrata tax checks --year 2026",
			"rastrata tax worksheet --year 2026 --form scheduleC",
		},
	},
	"agent": {
		Summary: "Inspect agent identity, read the bookkeeping guide, and install project instructions.",
		Options: [][2]string{
			{"--agent NAME", "Target agent: claude, codex, opencode, or all"},
			{"--format FMT", "Output format: text or json"},
		},
		Examples: []string{
			"rastrata agent status",
			"rastrata agent init --agent claude",
		},
	},
	"plugin": {
		Summary: "Build, test, discover, install, and sync out-of-process ingestion plugins.",
		Options: [][2]string{
			{"--dry-run", "Preview plugin sync without writing to your book"},
			{"--registry SRC", "Custom plugin registry URL or local file"},
		},
		Examples: []string{
			"rastrata plugin list",
			"rastrata plugin search stripe",
		},
	},
	"stripe": {
		Summary: "Inspect Stripe payout accounting, configure account mappings, and pull payouts.",
		Options: [][2]string{
			{"--filter STATE", "Filter payouts: all, waiting, mismatch, held, unmatched"},
			{"--format FMT", "Output format: text or json"},
		},
		Examples: []string{
			"rastrata stripe status",
			"rastrata stripe payouts --filter waiting",
		},
	},
	"xero": {
		Summary: "Import Xero exports, map accounts, and tie out balances against Rastrata.",
		Options: [][2]string{
			{"--file PATH", "CSV or Excel (.xlsx) export from Xero"},
			{"--import", "Persist imported Xero data (preview only without --import)"},
		},
		Examples: []string{
			"rastrata xero status",
			"rastrata xero mapping set --map 400=6010",
		},
	},
	"periods": {
		Summary: "Inspect accounting periods, extend fiscal calendars, and run year-end close.",
		Options: [][2]string{
			{"--commit", "Commit a prepared calendar change"},
			{"--format FMT", "Output format: text or json"},
		},
		Examples: []string{
			"rastrata periods list",
			"rastrata periods year-end 2025 --review",
		},
	},
	"banks": {
		Summary: "Inspect connected hosted bank accounts, map them to chart accounts, or stop importing.",
		Options: [][2]string{
			{"--account REF", "Chart account ID, code, or name for banks book"},
			{"--start-on DATE", "First day to import transactions from (YYYY-MM-DD)"},
			{"--format FMT", "Output format: text or json"},
		},
		Examples: []string{
			"rastrata banks status",
			"rastrata banks book fca_123 --account 1000 --start-on 2026-01-01",
		},
	},
	"members": {
		Summary: "List people with access to this business.",
		Options: [][2]string{
			{"--format FMT", "Output format: text or json"},
		},
		Examples: []string{
			"rastrata members list",
		},
	},
	"drafts": {
		Summary: "List, inspect, create, edit, recover, and discard journal drafts.",
		Extra: [][2]string{
			{"get ID", "Show one draft by ID"},
		},
		Options: [][2]string{
			{"--input FILE|-", "JSON draft payload (or - for stdin)"},
			{"--format FMT", "Output format: text or json"},
		},
		Examples: []string{
			"rastrata drafts list",
			"rastrata drafts get dr_123",
		},
	},
	"journal": {
		Summary: "Browse posted journal entries, inspect details, and prepare posts or reversals.",
		Extra: [][2]string{
			{"get ID", "Show one posted journal entry by ID"},
		},
		Options: [][2]string{
			{"--input FILE|-", "JSON query or prepare payload"},
			{"--format FMT", "Output format: text or json"},
		},
		Examples: []string{
			"rastrata journal list",
			"rastrata journal get jrn_123",
		},
	},
	"entries": {
		Summary: "Annotate posted journal entries with workpapers, tax tags, and receipt evidence.",
		Options: [][2]string{
			{"--attach FILE", "Attach a receipt, invoice, or check image"},
			{"--out FILE", "Destination path when downloading evidence"},
		},
		Examples: []string{
			"rastrata entries annotation jrn_123",
			`rastrata entries annotate jrn_123 --workpaper "Annual renewal" --attach receipt.pdf`,
		},
	},
	"sources": {
		Summary: "Inspect source records that originated drafts and journal entries.",
		Extra: [][2]string{
			{"get ID", "Show one source record by ID"},
		},
		Options: [][2]string{
			{"--format FMT", "Output format: text or json"},
		},
		Examples: []string{
			"rastrata sources list",
			"rastrata sources get src_123",
		},
	},
	"operations": {
		Summary: "Inspect operation status, commit reviewed plans, and resume interrupted writes.",
		Extra: [][2]string{
			{"status ID", "Check the disposition of a retained operation"},
			{"commit ID HASH", "Commit a prepared plan using its planId and planHash"},
			{"resume ID", "Resend the exact retained bytes of an interrupted write"},
			{"requests", "List retained write requests for this business"},
		},
		Options: [][2]string{
			{"--operation-id UUID", "Explicit idempotency identity for a write"},
		},
		Examples: []string{
			"rastrata operations requests",
			"rastrata operations status 5b0e2d8e-8d0d-4d4b-9d3a-1a2b3c4d5e6f",
		},
	},
	"changes": {
		Summary: "Audit every change to your books and mark changes as reviewed.",
		Extra: [][2]string{
			{"list", "List recent book changes (default when running bare rastrata changes)"},
		},
		Options: [][2]string{
			{"--since REF", "Start from last-review, last-close, a revision, or YYYY-MM-DD"},
			{"--format FMT", "Output format: text or json"},
		},
		Examples: []string{
			"rastrata changes --since last-review",
			"rastrata changes review",
		},
	},
	"classifier": {
		Summary: "Train, evaluate, and configure the automatic transaction classifier.",
		Options: [][2]string{
			{"--enabled true|false", "Enable or disable classifier suggestions"},
			{"--min-agreement N", "Minimum agreement threshold percentage"},
		},
		Examples: []string{
			"rastrata classifier status",
			"rastrata classifier train",
		},
	},
	"history": {
		Summary: "Import historical ledgers from prior accounting systems and tie out years.",
		Options: [][2]string{
			{"--as-of DATE", "Trial balance tie-out date"},
			{"--format FMT", "Output format: text or json"},
		},
		Examples: []string{
			"rastrata history status",
		},
	},
	"intake": {
		Summary: "Scan source folders, plan onboarding imports, and test statement recipes.",
		Options: [][2]string{
			{"--check", "Exit 3 when required onboarding items are still missing"},
			{"--format FMT", "Output format: text or json"},
		},
		Examples: []string{
			"rastrata intake status",
			"rastrata intake scan ./statements",
		},
	},
	"opening": {
		Summary: "Review and prepare opening balances for a new cutover date.",
		Options: [][2]string{
			{"--date DATE", "Opening balance date (YYYY-MM-DD)"},
			{"--balances LIST", "Comma-separated ACCOUNT=AMOUNT pairs"},
		},
		Examples: []string{
			"rastrata opening review --date 2026-01-01 --balances 1000=5000.00",
		},
	},
	"cutover": {
		Summary: "Set the books cutover date and verify cutover readiness.",
		Options: [][2]string{
			{"--date DATE", "Cutover date (YYYY-MM-DD)"},
			{"--check", "Exit 3 when cutover checklist is not ready"},
		},
		Examples: []string{
			"rastrata cutover show",
			"rastrata cutover checklist",
		},
	},
	"gaps": {
		Summary: "Track and resolve migration discrepancies found during tie-out.",
		Options: [][2]string{
			{"--status STATE", "Filter gaps: open, closed, or all"},
		},
		Examples: []string{
			"rastrata gaps list",
		},
	},
	"templates": {
		Summary: "Browse standard US chart of accounts templates.",
		Options: [][2]string{
			{"--basis BASIS", "Accounting basis: cash or accrual"},
		},
		Examples: []string{
			"rastrata templates list",
			"rastrata templates show sole-proprietor --basis cash",
		},
	},
	"export": {
		Summary: "Create, list, and download open-format book exports (rastrata-export-v1).",
		Options: [][2]string{
			{"--out PATH.zip", "Destination archive path for export download"},
		},
		Examples: []string{
			"rastrata export list",
			"rastrata export create",
		},
	},
	"backup": {
		Summary: "Manage local book backups, verification, restore drills, and backup folder.",
		Local:   true,
		Options: [][2]string{
			{"--operation-id UUID", "Resume an interrupted backup job"},
		},
		Examples: []string{
			"rastrata backup status",
			"rastrata backup create",
		},
	},
	"tokens": {
		Summary: "Create, list, audit, and revoke scoped local agent tokens.",
		Local:   true,
		Options: [][2]string{
			{"--preset NAME", "Permission preset: read-only, draft, or auto"},
		},
		Examples: []string{
			"rastrata tokens list --active",
			`rastrata tokens create --label "Bookkeeper" --preset draft`,
		},
	},
	"bankfeed": {
		Summary: "Connect, link, and sync local bank feeds via SimpleFIN Bridge.",
		Local:   true,
		Options: [][2]string{
			{"--once", "Run a single sync batch"},
		},
		Examples: []string{
			"rastrata bankfeed status",
			"rastrata bankfeed sync",
		},
	},
}

type builtinHelpSpec struct {
	Usage    string
	Summary  string
	Options  [][2]string
	Examples []string
}

var builtinHelpSpecs = map[string]builtinHelpSpec{
	"tui": {
		Usage:   "rastrata tui [--workspace SLUG] [--endpoint URL]",
		Summary: "Open the interactive terminal ledger.",
		Options: [][2]string{
			{"-w, --workspace SLUG", "Select a connected business"},
			{"--endpoint URL", "Override the API origin"},
			{"--no-color", "Disable ANSI styling"},
		},
		Examples: []string{
			"rastrata tui",
			"rastrata tui -w acme",
		},
	},
	"import": {
		Usage:   "rastrata import FILE --account ID|CODE|NAME [--preset ID | --profile NAME] [--dry-run=true] | presets | profiles | history | profile-save | profile-delete ID",
		Summary: "Import CSV, OFX, QFX, QBO, or XLSX bank statements and manage saved column profiles.",
		Options: [][2]string{
			{"--account REF", "Chart account ID, code, or name"},
			{"--dry-run=true", "Preview rows and diagnostics without importing"},
		},
	},
	"schema": {
		Usage:   "rastrata schema [OPERATION] | rastrata schema --check [--live]",
		Summary: "Print the application contract catalog or verify contract compatibility.",
		Options: [][2]string{
			{"--check", "Verify built-in schemas against the frozen contract"},
			{"--live", "Also check the connected service's live catalog (with --check)"},
		},
		Examples: []string{
			"rastrata schema inbox.list",
			"rastrata schema --check",
		},
	},
	"version": {
		Usage:   "rastrata version",
		Summary: "Print the CLI release and application contract version.",
		Examples: []string{
			"rastrata version",
			"rastrata -v",
		},
	},
	"call": {
		Usage:   "rastrata call OPERATION [--input FILE|-]",
		Summary: "Invoke any application operation directly with one JSON input object.",
		Options: [][2]string{
			{"--input FILE|-", "JSON object input file (or - for standard input)"},
			{"--operation-id UUID", "Explicit idempotency identity for writes"},
		},
		Examples: []string{
			"rastrata call book.get",
			`echo '{"page":1}' | rastrata call journal.list --input -`,
		},
	},
	"completion": {
		Usage:   "rastrata completion bash|zsh|fish|powershell",
		Summary: "Generate shell completion scripts for bash, zsh, fish, or PowerShell.",
		Examples: []string{
			"source <(rastrata completion zsh)",
			"rastrata completion bash > ~/.local/share/bash-completion/completions/rastrata",
		},
	},
	"login": {
		Usage:   "rastrata login [--alias SLUG] [--name TEXT] [--agent claude|codex|opencode|all|none] [--dir PATH] [--no-browser]",
		Summary: "Sign in through your browser and connect this folder to your business.",
		Options: [][2]string{
			{"--alias SLUG", "Short name for selecting this business with -w/--workspace"},
			{"--name TEXT", "Display name for this device in agent settings"},
			{"--agent TARGET", "Write project instructions for claude, codex, opencode, or all"},
			{"--dir PATH", "Folder to associate with the connection (default current folder)"},
			{"--no-browser", "Print the sign-in link instead of launching a browser"},
		},
		Examples: []string{
			"rastrata login",
			"rastrata login --alias acme --agent claude",
		},
	},
	"logout": {
		Usage:   "rastrata logout [--workspace SLUG|ID] [--all]",
		Summary: "Sign out and remove a connected business and cached token from this computer.",
		Options: [][2]string{
			{"-w, --workspace SLUG", "Specific business connection to remove"},
			{"--all", "Remove all connected businesses from this computer"},
		},
		Examples: []string{
			"rastrata logout",
			"rastrata logout --all",
		},
	},
	"disconnect": {
		Usage:   "rastrata disconnect [--workspace SLUG|ID] [--all]",
		Summary: "Remove a connected business and cached token from this computer.",
		Options: [][2]string{
			{"-w, --workspace SLUG", "Specific business connection to remove"},
			{"--all", "Remove all connected businesses from this computer"},
		},
		Examples: []string{
			"rastrata disconnect",
			"rastrata disconnect -w acme",
		},
	},
	"status": {
		Usage:   "rastrata status",
		Summary: "Show the active business connection and sign-in status (or local service status).",
		Examples: []string{
			"rastrata status",
			"rastrata status -w acme",
		},
	},
	"whoami": {
		Usage:   "rastrata whoami",
		Summary: "Show the active business, signed-in identity, access level, and token expiry.",
		Examples: []string{
			"rastrata whoami",
			"rastrata whoami --json",
		},
	},
	"open": {
		Usage:   "rastrata open [--print]",
		Summary: "Open Rastrata in your default browser.",
		Options: [][2]string{
			{"--print", "Print the web app URL without opening a browser"},
		},
		Examples: []string{
			"rastrata open",
			"rastrata open --print",
		},
	},
	"update": {
		Usage:   "rastrata update [--check] [--force]",
		Summary: "Update the rastrata CLI to the latest published release with SHA-256 verification.",
		Options: [][2]string{
			{"--check, -n", "Check for a newer release without installing"},
			{"--force", "Reinstall even when already on the latest version"},
		},
		Examples: []string{
			"rastrata update",
			"rastrata update --check",
		},
	},
	"upgrade": {
		Usage:   "rastrata upgrade [--check] [--force]",
		Summary: "Alias for rastrata update.",
		Options: [][2]string{
			{"--check, -n", "Check for a newer release without installing"},
			{"--force", "Reinstall even when already on the latest version"},
		},
		Examples: []string{
			"rastrata upgrade",
			"rastrata upgrade --check",
		},
	},
	"doctor": {
		Usage:   "rastrata doctor",
		Summary: "Check CLI version, PATH, configuration permissions, authentication, and service reachability.",
		Examples: []string{
			"rastrata doctor",
			"rastrata doctor --json",
		},
	},
	"uninstall": {
		Usage:   "rastrata uninstall [--purge] [--yes|-y] [--dry-run|-n]",
		Summary: "Remove the rastrata CLI binary from this computer.",
		Options: [][2]string{
			{"--purge", "Also remove saved credentials and cached tokens"},
			{"-y, --yes", "Skip the confirmation prompt"},
			{"-n, --dry-run", "Show what would be removed without deleting anything"},
		},
		Examples: []string{
			"rastrata uninstall --dry-run",
			"rastrata uninstall --purge --yes",
		},
	},
	"workspaces": {
		Usage:   "rastrata workspaces",
		Summary: "List connected businesses and highlight the active selection for this folder.",
		Examples: []string{
			"rastrata workspaces",
		},
	},
	"connect": {
		Usage:   "rastrata connect CODE [--name TEXT] [--alias SLUG] [--agent TARGET] [--dir PATH]",
		Summary: "Connect this folder using a one-time code from your business's agent settings.",
		Options: [][2]string{
			{"--alias SLUG", "Short selector name for --workspace"},
			{"--name TEXT", "Label for this agent connection"},
			{"--agent TARGET", "Write instructions for claude, codex, opencode, all, or none"},
		},
		Examples: []string{
			"rastrata connect R7K2-9QDM-4XHT --alias acme",
		},
	},
	"setup": {
		Usage:   "rastrata setup --name NAME --template ID [--basis cash|accrual] [--currency USD]",
		Summary: "Initialize a new book from a chart template in one step.",
		Options: [][2]string{
			{"--name NAME", "Business name"},
			{"--template ID", "Chart template ID (see rastrata templates list)"},
			{"--basis BASIS", "Accounting basis: cash (default) or accrual"},
		},
		Examples: []string{
			`rastrata setup --name "Acme LLC" --template llc-single --basis cash`,
		},
	},
	"context": {
		Usage:   "rastrata context",
		Summary: "Show the current book setup, permissions, and signed-in identity.",
		Examples: []string{
			"rastrata context",
		},
	},
	"capabilities": {
		Usage:   "rastrata capabilities",
		Summary: "List the operations and contract version supported by the connected service.",
		Examples: []string{
			"rastrata capabilities",
		},
	},
	"activity": {
		Usage:   "rastrata activity [ACCOUNT_ID] [--from YYYY-MM-DD] [--to YYYY-MM-DD] [--as-of YYYY-MM-DD] [--page N]",
		Summary: "Read one account's posted activity: running balances, the other account of each line, and its reconcile status.",
		Options: [][2]string{
			{"--account ID", "Account ID (or pass as the first positional argument)"},
			{"--from DATE", "Start date (YYYY-MM-DD, default Jan 1 of --to year)"},
			{"--to DATE", "End date (YYYY-MM-DD, default today)"},
			{"--as-of DATE", "Cutoff date (YYYY-MM-DD, default --to)"},
			{"--page N", "Page number for long ledgers"},
		},
		Examples: []string{
			"rastrata activity 1000",
			"rastrata activity 2020 --from 2026-11-20 --to 2026-12-04",
		},
	},
}

// hiddenCatalogOps lists internal control-plane and UI plumbing operations never shown in help all.
var hiddenCatalogOps = map[string]bool{
	"banks.offer":     true,
	"banks.receive":   true,
	"stripe.link":     true,
	"book.retire":     true,
	"book.unretire":   true,
	"book.access":     true,
	"book.usage":      true,
	"members.add":     true,
	"members.setRole": true,
	"members.remove":  true,
	"inbox.texts":     true,
	"taxSummary.get":  true,
}

func isHiddenCatalogOp(op api.Operation) bool {
	if hiddenCatalogOps[op.Name] {
		return true
	}
	if !buildinfo.CommandLineOnly() {
		return false
	}
	if op.Permission == "provision" {
		return true
	}
	switch op.Name {
	case "book.setup", "stripe.sync", "plugins.createToken", "plugins.listTokens", "plugins.revokeToken":
		return true
	}
	if strings.HasPrefix(op.Name, "tokens.") ||
		strings.HasPrefix(op.Name, "bankfeed.") ||
		strings.HasPrefix(op.Name, "backup.") {
		return true
	}
	return false
}

func isVisibleGroup(group string) bool {
	spec, ok := groupSpecs[group]
	if !ok {
		return false
	}
	if spec.Local && buildinfo.CommandLineOnly() {
		return false
	}
	return true
}

// firstSentence returns a concise first-sentence summary capped at maxLen characters.
func firstSentence(text string, maxLen int) string {
	text = strings.TrimSpace(strings.ReplaceAll(text, "\n", " "))
	if text == "" {
		return ""
	}
	// Cut at sentence boundary ". " when reasonably placed.
	if idx := strings.Index(text, ". "); idx >= 12 && idx+1 <= maxLen {
		text = text[:idx+1]
	}
	if maxLen > 3 && len(text) > maxLen {
		// Trim cleanly on a word boundary.
		cut := text[:maxLen-3]
		if space := strings.LastIndex(cut, " "); space > maxLen/2 {
			cut = cut[:space]
		}
		text = strings.TrimRight(cut, " ,;:-") + "..."
	}
	return text
}

// formatAlignedEntry writes a left-padded label + wrapped description with hanging indent.
func formatAlignedEntry(b *strings.Builder, t ledgerTheme, labelStyle func(string) string, label string, colWidth int, desc string) {
	labelW := ansi.StringWidth(label)
	padCount := colWidth - labelW
	if padCount < 2 {
		padCount = 2
	}
	descWidth := t.width - 2 - colWidth
	if descWidth < 28 {
		descWidth = 28
	}
	lines := wrapText(desc, descWidth)
	if len(lines) == 0 {
		b.WriteString("  " + labelStyle(label) + "\n")
		return
	}
	indent := strings.Repeat(" ", 2+colWidth)
	b.WriteString("  " + labelStyle(label) + strings.Repeat(" ", padCount) + t.value.Render(lines[0]) + "\n")
	for _, extra := range lines[1:] {
		b.WriteString(indent + t.value.Render(extra) + "\n")
	}
}

// shortGroupDesc extracts a clean one-line description for group help listings by stripping
// trailing inline usage syntax (": <cmd> [--flag...]") that belongs on `<cmd> --help`.
func shortGroupDesc(group, verb, summary string) string {
	text := strings.TrimSpace(summary)
	// Strip leading "<Group>: " label prefix (e.g. "Plugins: ", "Stripe: ", "Bank feed: ").
	if colon := strings.Index(text, ": "); colon > 0 && colon <= 14 {
		prefix := strings.ToLower(text[:colon])
		if prefix == group || prefix == group+"s" || strings.ReplaceAll(prefix, " ", "") == group {
			text = strings.TrimSpace(text[colon+2:])
		}
	}
	// Strip trailing inline usage after ": " or " [" / " <" when it repeats the command syntax.
	if colon := strings.Index(text, ": "); colon >= 10 {
		rest := strings.TrimSpace(text[colon+2:])
		if strings.HasPrefix(rest, verb+" ") ||
			strings.HasPrefix(rest, group+" "+verb) ||
			strings.HasPrefix(rest, "--") ||
			strings.HasPrefix(rest, "[") ||
			strings.HasPrefix(rest, "(") ||
			strings.HasPrefix(rest, "<") {
			text = strings.TrimSpace(text[:colon])
		}
	}
	for _, marker := range []string{" [--", " --", " <"} {
		if idx := strings.Index(text, marker); idx >= 16 {
			text = strings.TrimSpace(text[:idx])
		}
	}
	text = strings.TrimRight(text, " ,;:-")
	for _, dangling := range []string{", preview with", " preview with", " with"} {
		if strings.HasSuffix(strings.ToLower(text), dangling) {
			text = strings.TrimSpace(text[:len(text)-len(dangling)])
			text = strings.TrimRight(text, " ,;:-")
		}
	}
	if len(text) > 0 && text[0] >= 'a' && text[0] <= 'z' {
		text = strings.ToUpper(text[:1]) + text[1:]
	}
	return firstSentence(text, 96)
}

func groupSubcommands(group string) [][2]string {
	seen := map[string]string{}
	prefix := group + " "
	for name, cmd := range commands {
		if cmd.Local && buildinfo.CommandLineOnly() {
			continue
		}
		if strings.HasPrefix(name, prefix) {
			verb := strings.TrimPrefix(name, prefix)
			seen[verb] = shortGroupDesc(group, verb, cmd.Summary)
		}
	}
	for words, alias := range aliases {
		if alias.Local && buildinfo.CommandLineOnly() {
			continue
		}
		if strings.HasPrefix(words, prefix) {
			verb := strings.TrimPrefix(words, prefix)
			if _, exists := seen[verb]; exists {
				continue
			}
			desc := "Run " + alias.Operation
			if op, ok := api.FindOperation(alias.Operation); ok {
				desc = firstSentence(op.Description, 100)
			}
			seen[verb] = desc
		}
	}
	if spec, ok := groupSpecs[group]; ok {
		for _, extra := range spec.Extra {
			if _, exists := seen[extra[0]]; !exists {
				seen[extra[0]] = extra[1]
			}
		}
	}
	keys := make([]string, 0, len(seen))
	for k := range seen {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	out := make([][2]string, 0, len(keys))
	for _, k := range keys {
		out = append(out, [2]string{k, seen[k]})
	}
	return out
}

func renderGroupHelp(t ledgerTheme, group string) (string, bool) {
	spec, ok := groupSpecs[group]
	if !ok || (spec.Local && buildinfo.CommandLineOnly()) {
		return "", false
	}
	var b strings.Builder
	b.WriteString(t.title.Render("RASTRATA "+strings.ToUpper(group)) + "\n")
	b.WriteString(t.topRule() + "\n")
	b.WriteString(t.value.Render(spec.Summary) + "\n")

	subs := groupSubcommands(group)
	if len(subs) > 0 {
		b.WriteString("\n" + t.section.Render("COMMANDS") + "\n")
		colW := 18
		for _, sub := range subs {
			if w := ansi.StringWidth(sub[0]) + 2; w > colW && w <= 26 {
				colW = w
			}
		}
		for _, sub := range subs {
			formatAlignedEntry(&b, t, func(s string) string { return t.command.Render(s) }, sub[0], colW, sub[1])
		}
	}

	if len(spec.Options) > 0 {
		b.WriteString("\n" + t.section.Render("OPTIONS") + "\n")
		colW := 20
		for _, opt := range spec.Options {
			if w := ansi.StringWidth(opt[0]) + 2; w > colW && w <= 26 {
				colW = w
			}
		}
		for _, opt := range spec.Options {
			formatAlignedEntry(&b, t, func(s string) string { return t.label.Render(s) }, opt[0], colW, opt[1])
		}
	}

	if len(spec.Examples) > 0 {
		b.WriteString("\n" + t.section.Render("EXAMPLES") + "\n")
		for _, ex := range spec.Examples {
			b.WriteString("  " + t.muted.Render(ex) + "\n")
		}
	}

	b.WriteString("\n" + t.muted.Render("One command: rastrata "+group+" <command> --help") + "\n")
	return t.finalize(strings.TrimRight(b.String(), "\n")), true
}

func renderBuiltinHelp(t ledgerTheme, name string) (string, bool) {
	spec, ok := builtinHelpSpecs[name]
	if !ok {
		return "", false
	}
	var b strings.Builder
	b.WriteString(t.title.Render("rastrata "+name) + "\n")
	b.WriteString(t.topRule() + "\n")
	b.WriteString(t.value.Render(spec.Summary) + "\n")
	b.WriteString("\n" + t.section.Render("USAGE") + "\n  " + t.command.Render(spec.Usage) + "\n")
	if len(spec.Options) > 0 {
		b.WriteString("\n" + t.section.Render("OPTIONS") + "\n")
		colW := 20
		for _, opt := range spec.Options {
			if w := ansi.StringWidth(opt[0]) + 2; w > colW && w <= 26 {
				colW = w
			}
		}
		for _, opt := range spec.Options {
			formatAlignedEntry(&b, t, func(s string) string { return t.label.Render(s) }, opt[0], colW, opt[1])
		}
	}
	if len(spec.Examples) > 0 {
		b.WriteString("\n" + t.section.Render("EXAMPLES") + "\n")
		for _, ex := range spec.Examples {
			b.WriteString("  " + t.muted.Render(ex) + "\n")
		}
	}
	return t.finalize(strings.TrimRight(b.String(), "\n")), true
}

// commandHelp answers help for a command, group, alias, built-in, or `call OPERATION`.
func (r Runner) commandHelp(o Options) (int, bool) {
	words := o.Args
	if len(words) > 0 && words[0] == "help" {
		words = words[1:]
	}
	if len(words) == 0 {
		return 0, false
	}
	theme := newLedgerTheme(r.Output, o)

	// 1. Single-word group help (e.g. `rastrata inbox --help`, `rastrata payees --help`, `rastrata reports --help`).
	if len(words) == 1 && isVisibleGroup(words[0]) {
		if rendered, ok := renderGroupHelp(theme, words[0]); ok {
			writeStyled(r.Output, theme, rendered)
			return 0, true
		}
	}

	// 2. Single-word built-in help (tui, schema, version, call, completion, login, logout, status, whoami, open, etc.).
	if len(words) == 1 {
		if rendered, ok := renderBuiltinHelp(theme, words[0]); ok {
			writeStyled(r.Output, theme, rendered)
			return 0, true
		}
	}

	// 3. `call OPERATION --help`
	if len(words) == 2 && words[0] == "call" {
		if operation, exists := api.FindOperation(words[1]); exists {
			var b strings.Builder
			b.WriteString(theme.title.Render("rastrata call "+operation.Name+" --input -") + "\n")
			for _, line := range wrapText(firstSentence(operation.Description, 220), theme.width-2) {
				b.WriteString("  " + theme.value.Render(line) + "\n")
			}
			b.WriteString("  " + theme.muted.Render("Permission: "+operation.Permission+"  Schema: rastrata schema "+operation.Name) + "\n")
			writeStyled(r.Output, theme, b.String())
			return 0, true
		}
	}

	// 3b. Per-statement report help (e.g. `rastrata reports profit-loss --help`).
	if len(words) == 2 && words[0] == "reports" {
		if stmt, ok := reportStatements[words[1]]; ok {
			var b strings.Builder
			usage := "rastrata reports " + words[1]
			if words[1] != "calendar" {
				usage += " [--as-of YYYY-MM-DD]"
			}
			for _, f := range stmt.flags {
				usage += " [--" + f + " VAL]"
			}
			if stmt.exportable {
				usage += " [--format text|json|csv]"
			} else {
				usage += " [--format text|json]"
			}
			b.WriteString(theme.title.Render("rastrata reports "+words[1]) + "\n")
			b.WriteString(theme.topRule() + "\n")
			if op, found := api.FindOperation(stmt.operation); found {
				for _, line := range wrapText(firstSentence(op.Description, 200), theme.width-2) {
					b.WriteString(theme.value.Render(line) + "\n")
				}
			}
			b.WriteString("\n" + theme.section.Render("USAGE") + "\n  " + theme.command.Render(usage) + "\n")
			b.WriteString("\n" + theme.muted.Render("Schema: rastrata schema "+stmt.operation))
			writeStyled(r.Output, theme, b.String())
			return 0, true
		}
	}

	// 4. Exact registered command (3-word, 2-word, or 1-word).
	if command, registered := lookupCommand(words); registered {
		if command.Local && buildinfo.CommandLineOnly() {
			return r.localNotInPackage(o, command.Name), true
		}
		var b strings.Builder
		b.WriteString(theme.title.Render("rastrata "+command.Name) + "\n")
		for _, line := range wrapText(command.Summary, theme.width-2) {
			b.WriteString("  " + theme.value.Render(line) + "\n")
		}
		b.WriteString("\n" + theme.muted.Render("Full reference: rastrata help all"))
		writeStyled(r.Output, theme, b.String())
		return 0, true
	}

	// 5. Direct operation alias (e.g. `inbox summary`, `accounts list`, `drafts list`).
	name := strings.Join(words, " ")
	if alias, exists := aliases[name]; exists {
		if alias.Local && buildinfo.CommandLineOnly() {
			return r.localNotInPackage(o, name), true
		}
		var b strings.Builder
		b.WriteString(theme.title.Render("rastrata "+name) + " " + theme.muted.Render("runs the operation "+alias.Operation) + "\n")
		if op, ok := api.FindOperation(alias.Operation); ok {
			for _, line := range wrapText(firstSentence(op.Description, 200), theme.width-2) {
				b.WriteString("  " + theme.value.Render(line) + "\n")
			}
		}
		b.WriteString("  " + theme.muted.Render("Schema: rastrata schema "+alias.Operation+"  Input: --input FILE or - for stdin"))
		writeStyled(r.Output, theme, b.String())
		return 0, true
	}

	// 6. Special positional subcommands (`drafts get`, `journal get`, `sources get`, `operations status|commit|resume|requests`).
	if len(words) == 2 {
		switch name {
		case "drafts get", "journal get", "sources get":
			op := words[0] + ".get"
			writeStyled(r.Output, theme, theme.title.Render("rastrata "+name+" ID")+"\n  Show one record by ID.\n  "+theme.muted.Render("Schema: rastrata schema "+op))
			return 0, true
		case "operations status":
			writeStyled(r.Output, theme, theme.title.Render("rastrata operations status OPERATION_ID")+"\n  Check the status of a write operation.\n  "+theme.muted.Render("Schema: rastrata schema operations.get"))
			return 0, true
		case "operations resume":
			writeStyled(r.Output, theme, theme.title.Render("rastrata operations resume OPERATION_ID")+"\n  Resend the exact retained bytes of an interrupted write.")
			return 0, true
		case "operations requests":
			writeStyled(r.Output, theme, theme.title.Render("rastrata operations requests")+"\n  List locally retained write requests for this business.")
			return 0, true
		}
	}

	return 0, false
}

// levenshtein computes the edit distance between two lowercase ASCII/UTF-8 strings.
func levenshtein(a, b string) int {
	ar, br := []rune(a), []rune(b)
	if len(ar) == 0 {
		return len(br)
	}
	if len(br) == 0 {
		return len(ar)
	}
	prev := make([]int, len(br)+1)
	curr := make([]int, len(br)+1)
	for j := range prev {
		prev[j] = j
	}
	for i := 1; i <= len(ar); i++ {
		curr[0] = i
		for j := 1; j <= len(br); j++ {
			cost := 1
			if ar[i-1] == br[j-1] {
				cost = 0
			}
			del := prev[j] + 1
			ins := curr[j-1] + 1
			sub := prev[j-1] + cost
			curr[j] = min(del, min(ins, sub))
		}
		prev, curr = curr, prev
	}
	return prev[len(br)]
}

func closestMatch(input string, candidates []string) string {
	target := strings.ToLower(strings.TrimSpace(input))
	if target == "" {
		return ""
	}
	maxDist := 2
	if len(target) <= 3 {
		maxDist = 1
	}
	best := ""
	bestDist := maxDist + 1
	for _, cand := range candidates {
		c := strings.ToLower(cand)
		d := levenshtein(target, c)
		if d < bestDist || (d == bestDist && cand < best) {
			bestDist = d
			best = cand
		}
	}
	if bestDist <= maxDist {
		return best
	}
	return ""
}

func unknownFlagMessage(flagName string, args []string) string {
	if len(args) == 0 {
		if match := closestMatch(flagName, visibleTopLevelNames()); match != "" && levenshtein(strings.ToLower(flagName), strings.ToLower(match)) <= 1 {
			return fmt.Sprintf("unknown option --%s; did you mean \"rastrata %s\"?", flagName, match)
		}
	}
	globalFlags := []string{
		"endpoint", "workspace", "book", "input", "operation-id", "request-dir",
		"format", "json", "as-of", "revision", "no-color", "verbose", "quiet",
		"help", "version",
	}
	if match := closestMatch(flagName, globalFlags); match != "" {
		return fmt.Sprintf("unknown option --%s; did you mean \"--%s\"?", flagName, match)
	}
	return "unknown option --" + flagName
}

func visibleTopLevelNames() []string {
	seen := map[string]bool{
		"help": true, "version": true, "schema": true, "call": true, "tui": true, "completion": true,
	}
	for group, spec := range groupSpecs {
		if spec.Local && buildinfo.CommandLineOnly() {
			continue
		}
		seen[group] = true
	}
	for name, cmd := range commands {
		if cmd.Local && buildinfo.CommandLineOnly() {
			continue
		}
		first, _, _ := strings.Cut(name, " ")
		seen[first] = true
	}
	for words, alias := range aliases {
		if alias.Local && buildinfo.CommandLineOnly() {
			continue
		}
		first, _, _ := strings.Cut(words, " ")
		seen[first] = true
	}
	out := make([]string, 0, len(seen))
	for k := range seen {
		out = append(out, k)
	}
	sort.Strings(out)
	return out
}

// unknownCommand is the error for words that name no command. When the first word is a visible
// command group, it lists the group's visible subcommands and suggests close typo matches;
// otherwise it offers a "Did you mean...?" suggestion when a visible command is close.
func unknownCommand(args []string) error {
	message := "Unknown command or missing arguments; run rastrata help"
	if len(args) == 0 {
		return errors.New(message)
	}
	prefix := args[0] + " "
	verbs := map[string]bool{}
	for name, cmd := range commands {
		if cmd.Local && buildinfo.CommandLineOnly() {
			continue
		}
		if strings.HasPrefix(name, prefix) {
			verbs[strings.TrimPrefix(name, prefix)] = true
		}
	}
	for words, alias := range aliases {
		if alias.Local && buildinfo.CommandLineOnly() {
			continue
		}
		if strings.HasPrefix(words, prefix) {
			verbs[strings.TrimPrefix(words, prefix)] = true
		}
	}
	if spec, ok := groupSpecs[args[0]]; ok && (!spec.Local || !buildinfo.CommandLineOnly()) {
		for _, extra := range spec.Extra {
			verb, _, _ := strings.Cut(extra[0], " ")
			verbs[verb] = true
		}
	}
	if len(verbs) == 0 {
		if suggestion := closestMatch(args[0], visibleTopLevelNames()); suggestion != "" {
			return fmt.Errorf("%s. Did you mean %q?", message, "rastrata "+suggestion)
		}
		return errors.New(message)
	}
	names := make([]string, 0, len(verbs))
	for verb := range verbs {
		names = append(names, verb)
	}
	sort.Strings(names)
	suggestion := ""
	if len(args) >= 2 {
		if match := closestMatch(args[1], names); match != "" {
			suggestion = fmt.Sprintf(" Did you mean %q?", "rastrata "+args[0]+" "+match)
		}
	}
	return fmt.Errorf("%s.%s The %s commands are: %s. `rastrata %s %s --help` shows one command's options", message, suggestion, args[0], strings.Join(names, ", "), args[0], names[0])
}

// renderHelpAll renders the complete Swiss-ledger command and operation reference with
// terminal-width wrapping and zero internal/local leakage on Edition=cli.
func renderHelpAll(t ledgerTheme, o Options) string {
	var b strings.Builder

	b.WriteString(t.title.Render("RASTRATA "+buildinfo.Version+"  COMMAND REFERENCE") + "\n")
	b.WriteString(t.topRule() + "\n")

	b.WriteString("\n" + t.section.Render("OVERVIEW") + "\n")
	overview := [][2]string{
		{"context | capabilities | schema [OP] | version", "Book context, capabilities, schemas, and version"},
		{"accounts list | prepare-create | prepare-change", "Chart of accounts"},
		{"drafts list | get ID | create | save | discard", "Journal drafts"},
		{"journal list | get ID | prepare | prepare-reverse", "Posted journal entries"},
		{"reports STATEMENT --as-of YYYY-MM-DD", "Financial statements (--format csv for spreadsheets)"},
		{"periods list | prepare | year-end", "Accounting periods and year-end close"},
		{"operations status ID | commit ID HASH | resume ID", "Track, commit, and resume write operations"},
		{"call OPERATION --input FILE|-", "Call any operation with one JSON object"},
		{"completion bash|zsh|fish|powershell", "Generate shell completions"},
		{"tui", "Open the interactive terminal ledger"},
	}
	if !buildinfo.CommandLineOnly() {
		overview = append([][2]string{{"book setup --input setup.json", "Set up a local book from JSON"}}, overview...)
	}
	for _, row := range overview {
		b.WriteString("  " + t.command.Render(row[0]) + "\n")
	}

	b.WriteString("\n" + t.section.Render("OPTIONS") + "\n")
	opts := [][2]string{
		{"--endpoint URL", endpointHelp()},
		{"-w, --workspace SLUG", "Select a connected business (RASTRATA_WORKSPACE)"},
	}
	if !buildinfo.CommandLineOnly() {
		opts = append(opts, [2]string{"--book ID", "Explicit book scope (default local-book)"})
	}
	opts = append(opts,
		[2]string{"--input FILE|-", "One JSON input object (- reads standard input)"},
		[2]string{"--operation-id UUID", "Reuse only for identical write input"},
		[2]string{"--request-dir DIR", "Private durable request journal directory"},
		[2]string{"-f, --format FMT", "Output format: text (terminal), json (piped), csv"},
		[2]string{"--json", "Explicit JSON envelope on stdout, no ANSI"},
		[2]string{"--as-of DATE", "Report cutoff date (YYYY-MM-DD)"},
		[2]string{"--revision N", "Optional pinned book revision"},
		[2]string{"--no-color", "Disable ANSI styling"},
		[2]string{"--verbose", "Show detailed diagnostic notices"},
		[2]string{"-q, --quiet", "Suppress non-essential diagnostic notices"},
		[2]string{"-v, --version", "Print version (when no command is given)"},
		[2]string{"-h, --help", "Show help for any command or group"},
	)
	for _, opt := range opts {
		formatAlignedEntry(&b, t, func(s string) string { return t.label.Render(s) }, opt[0], 24, opt[1])
	}

	b.WriteString("\n")
	for _, paragraph := range strings.Split(strings.TrimRight(serviceHelp(), "\n")+"\n"+strings.TrimRight(accessHelp(), "\n")+"\nExit codes: 0 success, 2 usage/input, 3 rejection/conflict/denied, 4 connection/client failure, 5 unresolved write.", "\n") {
		for _, line := range wrapText(paragraph, t.width) {
			b.WriteString(line + "\n")
		}
	}

	b.WriteString("\n" + t.section.Render("COMMANDS") + "\n")
	names := make([]string, 0, len(commands))
	for name, command := range commands {
		if command.Local && buildinfo.CommandLineOnly() {
			continue
		}
		names = append(names, name)
	}
	sort.Strings(names)
	for _, name := range names {
		summary := firstSentence(commands[name].Summary, 120)
		formatAlignedEntry(&b, t, func(s string) string { return t.command.Render(s) }, name, 26, summary)
	}

	b.WriteString("\n" + t.section.Render("Application operations") + " " + t.muted.Render("(stable operations will not break; previews may change)") + "\n")
	for _, operation := range api.Catalog() {
		if isHiddenCatalogOp(operation) {
			continue
		}
		mode := "read"
		if operation.Writes {
			mode = "write"
		}
		stability := api.Stability(operation.Name)
		desc := firstSentence(operation.Description, 120)
		if operation.Deprecated != "" {
			desc = "Deprecated: " + operation.Deprecated + " " + desc
		}
		meta := fmt.Sprintf("%-26s %-5s %-9s %-7s", operation.Name, mode, operation.Permission, stability)
		formatAlignedEntry(&b, t, func(s string) string { return t.label.Render(s) }, meta, 51, desc)
	}

	b.WriteString("\n")
	if buildinfo.CommandLineOnly() {
		b.WriteString(t.muted.Render("Connection: "+o.Endpoint) + "\n")
	} else {
		b.WriteString(t.muted.Render("Connection: "+o.Endpoint+"  Book: "+o.BookID) + "\n")
	}
	return t.finalize(strings.TrimRight(b.String(), "\n"))
}
