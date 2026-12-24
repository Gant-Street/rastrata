package cli

import (
	"bytes"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/charmbracelet/x/ansi"

	"github.com/Gant-Street/rastrata/apps/terminal/internal/agentkit"
	"github.com/Gant-Street/rastrata/apps/terminal/internal/api"
	"github.com/Gant-Street/rastrata/apps/terminal/internal/buildinfo"
)

// renderConciseHelp builds the single-screen Swiss-ledger command overview printed by
// bare `rastrata`, `rastrata help`, and `rastrata --help`.
func renderConciseHelp(t ledgerTheme, o Options) string {
	var b strings.Builder

	b.WriteString(t.title.Render("RASTRATA") + "  " + t.muted.Render(buildinfo.Version) + "\n")
	b.WriteString(t.topRule() + "\n")
	b.WriteString(t.value.Render("Bookkeeping for US small businesses.") + "\n")

	type item struct {
		cmd  string
		desc string
	}
	writeGroup := func(heading string, items []item) {
		b.WriteString("\n" + t.section.Render(heading) + "\n")
		for _, it := range items {
			padCount := 16 - ansi.StringWidth(it.cmd)
			if padCount < 2 {
				padCount = 2
			}
			b.WriteString("  " + t.command.Render(it.cmd) + strings.Repeat(" ", padCount) + t.value.Render(it.desc) + "\n")
		}
	}

	writeGroup("GETTING STARTED", []item{
		{"login", "Sign in through your browser and connect this folder (also: logout)"},
		{"status", "Check signed-in business and access (also: whoami, workspaces)"},
		{"connect", "Connect with a one-time code from agent settings"},
		{"setup", "Initialize a new book from a US chart template"},
		{"tui", "Open the interactive terminal ledger"},
	})
	writeGroup("DAILY BOOKS", []item{
		{"book", "View or update business setup, legal details, and preferences"},
		{"import", "Import statements (also: banks, stripe, xero, history)"},
		{"inbox", "Review, categorize, and post imported transactions"},
		{"accounts", "List, create, change, or tag chart of accounts"},
		{"journal", "Browse, prepare, post, or reverse entries (also: drafts, periods)"},
		{"rules", "Automate categorization rules and classifier"},
		{"reconcile", "Reconcile bank and card accounts to statements"},
	})
	writeGroup("REPORTS & TAX", []item{
		{"reports", "Financial statements, cash flow, variance (also: activity, changes)"},
		{"payees", "Manage payees and spending totals"},
		{"tax", "Tax schedules, 1099 vendors, sales tax, and CPA packets"},
	})
	cliItems := []item{
		{"agent", "Set up agent instructions, read guide, check status"},
		{"plugin", "Build, test, install, and sync ingestion plugins"},
	}
	if buildinfo.CommandLineOnly() {
		cliItems = append(cliItems,
			item{"update", "Update the CLI to the latest release"},
			item{"doctor", "Check CLI health, PATH, credentials, and connectivity"},
		)
	}
	writeGroup("AGENTS & CLI", cliItems)
	if !buildinfo.CommandLineOnly() {
		writeGroup("LOCAL SERVICE", []item{
			{"install", "Manage the local login service (start, stop, status, logs, doctor, open, update, uninstall)"},
			{"backup", "Back up, verify, and restore local books (also: export)"},
			{"tokens", "Create and revoke local agent tokens (also: bankfeed)"},
		})
	}

	b.WriteString("\n" + t.section.Render("OPTIONS") + "\n")
	for _, opt := range [][2]string{
		{"-w, --workspace SLUG", "Select a connected business (RASTRATA_WORKSPACE)"},
		{"-f, --format FMT", "Output format: text (terminal), json (piped), csv"},
		{"--json", "Explicit JSON envelope on stdout, no ANSI"},
		{"-v, --version", "Print version"},
	} {
		padCount := 22 - ansi.StringWidth(opt[0])
		if padCount < 2 {
			padCount = 2
		}
		b.WriteString("  " + t.label.Render(opt[0]) + strings.Repeat(" ", padCount) + t.value.Render(opt[1]) + "\n")
	}

	b.WriteString("\n")
	if buildinfo.CommandLineOnly() {
		b.WriteString(t.muted.Render("Hosted books: ") + t.link(hostedEndpoint) + "\n")
	} else {
		b.WriteString(t.muted.Render("Connection: "+o.Endpoint+"  Book: "+o.BookID) + "\n")
	}
	b.WriteString(t.muted.Render("Full reference: rastrata help all   One command: rastrata <cmd> --help") + "\n")

	return t.finalize(strings.TrimRight(b.String(), "\n"))
}

// renderTextResult formats command data under text mode using Swiss-ledger tables and cards.
// Generic `call` operations and unrecognized shapes fall back cleanly to indented JSON.
func renderTextResult(t ledgerTheme, o Options, data json.RawMessage, statement string) string {
	if len(o.Args) == 0 || o.Args[0] == "call" {
		return indentJSON(data)
	}
	var rendered string
	var ok bool
	first := o.Args[0]
	second := ""
	if len(o.Args) > 1 {
		second = o.Args[1]
	}

	switch {
	case first == "context" || first == "setup" || (first == "book" && (second == "get" || second == "update" || second == "setup" || second == "configure")):
		rendered, ok = renderBookText(t, data)
	case first == "accounts" && second == "list":
		rendered, ok = renderAccountsText(t, data)
	case first == "inbox" && second == "list":
		rendered, ok = renderInboxListText(t, data)
	case first == "inbox" && second == "summary":
		rendered, ok = renderInboxSummaryText(t, data)
	case first == "inbox" && second == "show":
		rendered, ok = renderInboxDetailText(t, data)
	case first == "inbox" && second == "sources":
		rendered, ok = renderInboxSourcesText(t, data)
	case first == "inbox" && second == "balances":
		rendered, ok = renderInboxBalancesText(t, data)
	case first == "inbox" && (second == "accept" || second == "categorize" || second == "post" || second == "exclude" || second == "restore"):
		rendered, ok = renderInboxActionText(t, second, data)
	case first == "inbox" && second == "undo":
		rendered, ok = renderInboxUndoText(t, data)
	case first == "reports" && statement != "":
		rendered, ok = renderReportText(t, data, statement)
	case first == "journal" && second == "list":
		rendered, ok = renderJournalListText(t, data)
	case first == "journal" && second == "get":
		rendered, ok = renderJournalDetailText(t, data)
	case first == "drafts" && second == "list":
		rendered, ok = renderDraftsListText(t, data)
	case first == "drafts" && second == "get":
		rendered, ok = renderDraftDetailText(t, data)
	case first == "periods" && second == "list":
		rendered, ok = renderPeriodsListText(t, data)
	case first == "payees" && (second == "" || second == "list"):
		rendered, ok = renderPayeesListText(t, data)
	case first == "payees" && second == "totals":
		rendered, ok = renderPayeesTotalsText(t, data)
	case first == "payees" && second == "show":
		rendered, ok = renderPayeeDetailText(t, data)
	case first == "activity":
		rendered, ok = renderActivityText(t, data)
	case first == "rules" && second == "list":
		rendered, ok = renderRulesListText(t, data)
	case first == "rules" && second == "show":
		rendered, ok = renderRuleDetailText(t, data)
	case first == "rules" && (second == "create" || second == "update" || second == "enable" || second == "disable" || second == "delete" || second == "move"):
		rendered, ok = renderRuleRecordText(t, second, data)
	case first == "rules" && second == "test":
		rendered, ok = renderRuleTestText(t, data)
	case first == "rules" && second == "suggest":
		rendered, ok = renderRuleSuggestText(t, data)
	case first == "reconcile" && second == "status":
		rendered, ok = renderReconcileStatusText(t, data)
	case first == "reconcile" && second == "list":
		rendered, ok = renderReconcileListText(t, data)
	case first == "reconcile" && second == "show":
		rendered, ok = renderReconcileDetailText(t, data)
	case first == "tax" && second == "worksheet":
		rendered, ok = renderTaxWorksheetText(t, data)
	case first == "tax" && second == "checks":
		rendered, ok = renderTaxChecksText(t, data)
	case first == "tax" && second == "vendors":
		rendered, ok = renderTaxVendorsText(t, data)
	case first == "tax" && second == "sales":
		rendered, ok = renderTaxSalesText(t, data)
	case first == "stripe" && second == "status":
		rendered, ok = renderStripeStatusText(t, data)
	case first == "stripe" && second == "payouts":
		rendered, ok = renderStripePayoutsText(t, data)
	case first == "plugin" && second == "list":
		rendered, ok = renderPluginListText(t, data)
	case first == "plugin" && second == "status":
		rendered, ok = renderPluginDetailText(t, data)
	case first == "export" && second == "list":
		rendered, ok = renderExportListText(t, data)
	case first == "banks" && second == "status":
		rendered, ok = renderBanksStatusText(t, data)
	case first == "members" && second == "list":
		rendered, ok = renderMembersListText(t, data)
	case first == "templates" && second == "list":
		rendered, ok = renderTemplatesListText(t, data)
	case first == "workspaces":
		rendered, ok = renderWorkspacesText(t, data)
	case first == "login" || first == "connect":
		rendered, ok = renderConnectText(t, data)
	case first == "disconnect" || first == "logout":
		rendered, ok = renderDisconnectText(t, data)
	case first == "whoami" || (first == "status" && buildinfo.CommandLineOnly()):
		rendered, ok = renderHostedStatusText(t, data)
	case first == "update" || first == "upgrade":
		rendered, ok = renderHostedUpdateText(t, data)
	case first == "doctor" && buildinfo.CommandLineOnly():
		rendered, ok = renderHostedDoctorText(t, data)
	case first == "uninstall" && buildinfo.CommandLineOnly():
		rendered, ok = renderHostedUninstallText(t, data)
	case first == "agent" && second == "status":
		rendered, ok = renderAgentStatusText(t, data)
	case first == "agent" && second == "init":
		rendered, ok = renderAgentInitText(t, data)
	}
	if ok && rendered != "" {
		return t.finalize(rendered)
	}
	return indentJSON(data)
}

func indentJSON(raw json.RawMessage) string {
	var formatted bytes.Buffer
	if err := json.Indent(&formatted, raw, "", "  "); err != nil {
		return string(raw)
	}
	return formatted.String()
}

func formatMoney(amount string) string {
	trimmed := strings.TrimSpace(amount)
	if trimmed == "" || trimmed == "-" {
		return "-"
	}
	return shadowGrouped(trimmed)
}

func cleanText(s string) string {
	return shadowPlain(s)
}

func optStr(p *string, fallback string) string {
	if p == nil || strings.TrimSpace(*p) == "" {
		return fallback
	}
	return cleanText(*p)
}

// ---- book -----------------------------------------------------------------------------------

func renderBookText(t ledgerTheme, data json.RawMessage) (string, bool) {
	var book api.BookContext
	if err := json.Unmarshal(data, &book); err != nil || book.BookID == "" {
		return "", false
	}
	hosted := buildinfo.CommandLineOnly() || book.Mode == "hosted"
	title := "BOOK"
	subtitle := ""
	if !hosted {
		subtitle = book.BookID
	}
	pairs := [][2]string{}
	if book.Setup != nil {
		title = cleanText(book.Setup.Name)
		subtitle = book.Setup.Currency
		basis := "accrual"
		if book.Setup.Basis != nil && *book.Setup.Basis != "" {
			basis = *book.Setup.Basis
		}
		calendarVal := fmt.Sprintf("%d (%s)", book.Setup.FiscalYear, book.Setup.PeriodModel)
		if book.Setup.CalendarThrough != nil && *book.Setup.CalendarThrough > book.Setup.FiscalYear {
			startMonth := "January"
			if book.Setup.FiscalYearStartMonth != nil && *book.Setup.FiscalYearStartMonth >= 1 && *book.Setup.FiscalYearStartMonth <= 12 {
				startMonth = time.Month(*book.Setup.FiscalYearStartMonth).String()
			}
			calendarVal = fmt.Sprintf("%s start, %s (through %d)", startMonth, book.Setup.PeriodModel, *book.Setup.CalendarThrough)
		}
		calLabel := "Fiscal year"
		if book.Setup.CalendarThrough != nil && *book.Setup.CalendarThrough > book.Setup.FiscalYear {
			calLabel = "Calendar"
		}
		pairs = append(pairs,
			[2]string{"Currency", book.Setup.Currency},
			[2]string{"Basis", basis},
			[2]string{calLabel, calendarVal},
		)
		if book.Setup.BooksStartOn != nil && *book.Setup.BooksStartOn != "" {
			pairs = append(pairs, [2]string{"Books start", *book.Setup.BooksStartOn})
		}
		if book.Head == nil {
			pairs = append(pairs, [2]string{"Accounts", fmt.Sprintf("%d", len(book.Setup.Accounts))})
		}
	} else {
		pairs = append(pairs, [2]string{"Setup", t.attentionCell("Not set up yet")})
	}
	if !hosted {
		if book.Mode != "" {
			pairs = append(pairs, [2]string{"Mode", book.Mode})
		}
		if book.Head != nil {
			pairs = append(pairs, [2]string{"Revision", book.Head.BookRevision})
		}
	}
	if book.Principal != nil {
		who := book.Principal.Kind
		if book.Principal.Label != nil && *book.Principal.Label != "" {
			who = cleanText(*book.Principal.Label) + " (" + book.Principal.Kind + ")"
		}
		pairs = append(pairs, [2]string{"Signed in as", who})
	}
	if len(book.Permissions) > 0 {
		pairs = append(pairs, [2]string{"Access", accessModeLabel(book.Permissions)})
	}
	rule := t.topRule()
	if book.Setup == nil {
		rule = t.attentionRule()
	}
	return t.renderKV(title, subtitle, rule, pairs), true
}

// ---- accounts -------------------------------------------------------------------------------

func renderAccountsText(t ledgerTheme, data json.RawMessage) (string, bool) {
	var list api.AccountList
	if err := json.Unmarshal(data, &list); err != nil || list.Accounts == nil {
		return "", false
	}
	var b strings.Builder
	subtitle := fmt.Sprintf("%d accounts", len(list.Accounts))
	if list.Currency != "" {
		subtitle = list.Currency + "  " + subtitle
	}
	b.WriteString(t.title.Render("CHART OF ACCOUNTS") + "  " + t.muted.Render(subtitle) + "\n")
	if len(list.Accounts) == 0 {
		b.WriteString(t.topRule() + "\n" + t.muted.Render("No accounts yet.") + "\n")
		return b.String(), true
	}

	hasClosed := false
	for _, acc := range list.Accounts {
		if acc.ClosedOn != nil && *acc.ClosedOn != "" {
			hasClosed = true
			break
		}
	}
	balHeader := "BALANCE"
	if list.Currency != "" {
		balHeader = "BALANCE, " + list.Currency
	}
	headers := []string{"CODE", "ACCOUNT", "TYPE", balHeader}
	rightCols := map[int]bool{3: true}
	if hasClosed {
		headers = append(headers, "CLOSED")
	}
	rows := make([][]string, 0, len(list.Accounts))
	for _, acc := range list.Accounts {
		row := []string{
			cleanText(acc.Code),
			shadowClip(acc.Name, 40),
			acc.Role,
			formatMoney(acc.Balance),
		}
		if hasClosed {
			closed := ""
			if acc.ClosedOn != nil {
				closed = *acc.ClosedOn
			}
			row = append(row, closed)
		}
		rows = append(rows, row)
	}
	b.WriteString(t.renderTable(headers, rows, rightCols, nil))
	return b.String(), true
}

// ---- inbox ----------------------------------------------------------------------------------

func renderInboxListText(t ledgerTheme, data json.RawMessage) (string, bool) {
	var page api.InboxPage
	if err := json.Unmarshal(data, &page); err != nil || page.Items == nil {
		return "", false
	}
	var b strings.Builder
	b.WriteString(t.title.Render("INBOX"))
	if page.Counts.ToReview > 0 {
		b.WriteString("  " + t.attentionCell(fmt.Sprintf("%d to review", page.Counts.ToReview)))
	}
	if page.Counts.Drafted > 0 {
		b.WriteString("  " + t.muted.Render(fmt.Sprintf("%d drafted", page.Counts.Drafted)))
	}
	b.WriteString("\n")

	if len(page.Items) == 0 {
		b.WriteString(t.topRule() + "\n" + t.muted.Render("Nothing waiting in this view.") + "\n")
		return b.String(), true
	}

	headers := []string{"ID", "DATE", "DESCRIPTION", "AMOUNT", "STATE"}
	rightCols := map[int]bool{3: true}
	attentionRows := map[int]bool{}
	rows := make([][]string, 0, len(page.Items))
	for i, item := range page.Items {
		desc := item.Line.Description
		// A Stripe payout written down by its id reads by the name the books give it; --json keeps both.
		if item.Line.Name != nil && *item.Line.Name != "" {
			desc = *item.Line.Name
		}
		if item.Line.Counterparty != nil && *item.Line.Counterparty != "" && !strings.Contains(strings.ToLower(desc), strings.ToLower(*item.Line.Counterparty)) {
			desc = *item.Line.Counterparty + "  " + desc
		}
		amt := formatMoney(item.Line.Amount)
		if item.Line.Currency != "" {
			amt += " " + cleanText(item.Line.Currency)
		}
		state := string(item.Status)
		if item.CoveredBy != nil {
			state = "covered"
		} else if state == "new" || state == "proposed" {
			attentionRows[i] = true
			state = "■ " + state
		}
		rows = append(rows, []string{
			cleanText(item.ID),
			cleanText(item.Line.Date),
			shadowClip(desc, 34),
			amt,
			state,
		})
	}
	b.WriteString(t.renderTable(headers, rows, rightCols, attentionRows))
	if page.Count > len(page.Items) {
		b.WriteString("\n" + t.muted.Render(fmt.Sprintf("Page %d  showing %d of %d", page.Page, len(page.Items), page.Count)))
	}
	return b.String(), true
}

func renderInboxSummaryText(t ledgerTheme, data json.RawMessage) (string, bool) {
	var summary api.InboxSummary
	if err := json.Unmarshal(data, &summary); err != nil || summary.Sources == nil {
		return "", false
	}
	rule := t.topRule()
	if summary.Counts.ToReview > 0 || summary.Unmapped > 0 {
		rule = t.attentionRule()
	}
	toReview := "0"
	if summary.Counts.ToReview > 0 {
		toReview = t.attentionCell(fmt.Sprintf("%d waiting for review", summary.Counts.ToReview))
	}
	pairs := [][2]string{
		{"Needs review", toReview},
		{"Drafted", fmt.Sprintf("%d", summary.Counts.Drafted)},
		{"Posted", fmt.Sprintf("%d", summary.Counts.Posted)},
		{"Excluded", fmt.Sprintf("%d", summary.Counts.Excluded)},
		{"Total", fmt.Sprintf("%d", summary.Counts.Total)},
	}
	if summary.Unmapped > 0 {
		pairs = append(pairs, [2]string{"Unmapped", t.attentionCell(fmt.Sprintf("%d source(s) need an account", summary.Unmapped))})
	}
	if summary.OldestToReviewOn != nil && *summary.OldestToReviewOn != "" {
		pairs = append(pairs, [2]string{"Oldest", *summary.OldestToReviewOn})
	}
	// Stripe payouts arrive in the bank while Stripe is not connected: connecting it in Settings splits each one into
	// the sales and fees behind it.
	if summary.ConnectStripe != nil && summary.ConnectStripe.Payouts > 0 {
		pairs = append(pairs, [2]string{"Stripe", fmt.Sprintf("%d deposits look like Stripe payouts, and Stripe is not connected", summary.ConnectStripe.Payouts)})
	}
	var b strings.Builder
	b.WriteString(t.renderKV("INBOX SUMMARY", "", rule, pairs))
	if len(summary.Sources) > 0 {
		headers := []string{"PROVIDER", "SOURCE", "ACCOUNT", "TO REVIEW", "TOTAL"}
		rightCols := map[int]bool{3: true, 4: true}
		rows := make([][]string, 0, len(summary.Sources))
		for _, src := range summary.Sources {
			acct := optStr(src.LedgerAccountID, "-")
			rows = append(rows, []string{
				cleanText(src.Provider),
				shadowClip(src.AccountKey, 28),
				acct,
				fmt.Sprintf("%d", src.Counts.ToReview),
				fmt.Sprintf("%d", src.Counts.Total),
			})
		}
		b.WriteString("\n\n" + t.renderTable(headers, rows, rightCols, nil))
	}
	return b.String(), true
}

func renderInboxDetailText(t ledgerTheme, data json.RawMessage) (string, bool) {
	var detail api.InboxDetail
	if err := json.Unmarshal(data, &detail); err != nil || detail.Item.ID == "" {
		return "", false
	}
	item := detail.Item
	rule := t.topRule()
	state := string(item.Status)
	if state == "new" || state == "proposed" {
		rule = t.attentionRule()
		state = t.attentionCell(state)
	}
	amt := formatMoney(item.Line.Amount)
	if item.Line.Currency != "" {
		amt += " " + cleanText(item.Line.Currency)
	}
	pairs := [][2]string{
		{"Item", cleanText(item.ID)},
		{"Date", cleanText(item.Line.Date)},
		{"Amount", amt},
		{"State", state},
		{"Description", cleanText(item.Line.Description)},
	}
	if item.Line.Counterparty != nil && *item.Line.Counterparty != "" {
		pairs = append(pairs, [2]string{"Counterparty", cleanText(*item.Line.Counterparty)})
	}
	if detail.Provenance.Provider != "" {
		pairs = append(pairs, [2]string{"Source", cleanText(detail.Provenance.Provider + "  " + detail.Provenance.AccountKey)})
	}
	var b strings.Builder
	b.WriteString(t.renderKV("TRANSACTION", cleanText(item.ID), rule, pairs))
	if len(detail.Proposals) > 0 {
		headers := []string{"PROPOSER", "KIND", "CONFIDENCE", "REASON"}
		rightCols := map[int]bool{2: true}
		rows := make([][]string, 0, len(detail.Proposals))
		for _, p := range detail.Proposals {
			reason := ""
			if len(p.Reasons) > 0 {
				reason = shadowClip(p.Reasons[0], 42)
			}
			rows = append(rows, []string{
				cleanText(p.Proposer),
				cleanText(p.Kind),
				fmt.Sprintf("%d%%", p.Confidence),
				reason,
			})
		}
		b.WriteString("\n\n" + t.section.Render("SUGGESTIONS") + "\n" + t.renderTable(headers, rows, rightCols, nil))
	}
	return b.String(), true
}

func renderInboxSourcesText(t ledgerTheme, data json.RawMessage) (string, bool) {
	var list api.InboxSourceList
	if err := json.Unmarshal(data, &list); err != nil || list.Sources == nil {
		return "", false
	}
	var b strings.Builder
	b.WriteString(t.title.Render("INBOX SOURCES") + "  " + t.muted.Render(fmt.Sprintf("%d", len(list.Sources))) + "\n")
	if len(list.Sources) == 0 {
		b.WriteString(t.topRule() + "\n" + t.muted.Render("No statement or feed sources yet."))
		return b.String(), true
	}
	headers := []string{"PROVIDER", "SOURCE", "ACCOUNT", "CUTOVER", "TO REVIEW", "TOTAL"}
	rightCols := map[int]bool{4: true, 5: true}
	attention := map[int]bool{}
	rows := make([][]string, 0, len(list.Sources))
	for i, src := range list.Sources {
		acct := optStr(src.LedgerAccountID, "unmapped")
		if src.LedgerAccountID == nil || *src.LedgerAccountID == "" {
			attention[i] = true
		}
		rows = append(rows, []string{
			cleanText(src.Provider),
			shadowClip(src.AccountKey, 24),
			acct,
			optStr(src.StartOn, "-"),
			fmt.Sprintf("%d", src.Counts.ToReview),
			fmt.Sprintf("%d", src.Counts.Total),
		})
	}
	b.WriteString(t.renderTable(headers, rows, rightCols, attention))
	return b.String(), true
}

func renderInboxBalancesText(t ledgerTheme, data json.RawMessage) (string, bool) {
	var list api.InboxBalanceCheckList
	if err := json.Unmarshal(data, &list); err != nil || list.Checks == nil {
		return "", false
	}
	var b strings.Builder
	b.WriteString(t.title.Render("BALANCE CHECKS") + "  " + t.muted.Render(fmt.Sprintf("%d", len(list.Checks))) + "\n")
	if len(list.Checks) == 0 {
		b.WriteString(t.topRule() + "\n" + t.muted.Render("No provider balance checks recorded yet."))
		return b.String(), true
	}
	headers := []string{"SOURCE", "AS OF", "REPORTED", "LEDGER", "WAITING", "DIFF"}
	rightCols := map[int]bool{2: true, 3: true, 4: true, 5: true}
	attention := map[int]bool{}
	rows := make([][]string, 0, len(list.Checks))
	for i, chk := range list.Checks {
		diff := "-"
		if chk.Difference != nil {
			diff = formatMoney(*chk.Difference)
			if *chk.Difference != "0.00" && *chk.Difference != "-0.00" {
				attention[i] = true
			}
		}
		rows = append(rows, []string{
			shadowClip(chk.Provider+" "+chk.AccountKey, 24),
			cleanText(chk.AsOf),
			formatMoney(chk.Reported),
			formatMoney(optStr(chk.Ledger, "-")),
			formatMoney(optStr(chk.Waiting, "-")),
			diff,
		})
	}
	b.WriteString(t.renderTable(headers, rows, rightCols, attention))
	return b.String(), true
}

func renderInboxActionText(t ledgerTheme, action string, data json.RawMessage) (string, bool) {
	var rep api.InboxActionReport
	if err := json.Unmarshal(data, &rep); err != nil || rep.Results == nil {
		return "", false
	}
	rule := t.topRule()
	if rep.Failed > 0 {
		rule = t.errorRule()
	} else if rep.Remaining > 0 || rep.Skipped > 0 {
		rule = t.attentionRule()
	}
	title := "INBOX " + strings.ToUpper(action)
	subtitle := ""
	if rep.DryRun != nil && *rep.DryRun {
		subtitle = "dry run"
	}
	pairs := [][2]string{
		{"Applied", fmt.Sprintf("%d", rep.Applied)},
		{"Skipped", fmt.Sprintf("%d", rep.Skipped)},
		{"Failed", fmt.Sprintf("%d", rep.Failed)},
	}
	if rep.Remaining > 0 {
		pairs = append(pairs, [2]string{"Remaining", t.attentionCell(fmt.Sprintf("%d more", rep.Remaining))})
	}
	return t.renderKV(title, subtitle, rule, pairs), true
}

func renderInboxUndoText(t ledgerTheme, data json.RawMessage) (string, bool) {
	var rep api.InboxUndoReport
	if err := json.Unmarshal(data, &rep); err != nil || rep.Results == nil {
		return "", false
	}
	rule := t.topRule()
	if rep.Failed > 0 {
		rule = t.errorRule()
	} else if rep.Remaining > 0 {
		rule = t.attentionRule()
	}
	pairs := [][2]string{
		{"Reversed", fmt.Sprintf("%d", rep.Applied)},
		{"Skipped", fmt.Sprintf("%d", rep.Skipped)},
		{"Failed", fmt.Sprintf("%d", rep.Failed)},
	}
	if rep.Remaining > 0 {
		pairs = append(pairs, [2]string{"Remaining", t.attentionCell(fmt.Sprintf("%d more", rep.Remaining))})
	}
	return t.renderKV("INBOX UNDO", "", rule, pairs), true
}

// ---- reports --------------------------------------------------------------------------------

type narrowedReport struct {
	AsOf        string          `json:"asOf"`
	PeriodStart string          `json:"periodStart"`
	Basis       string          `json:"basis"`
	Currency    string          `json:"currency"`
	Statement   json.RawMessage `json:"statement"`
}

func renderReportText(t ledgerTheme, data json.RawMessage, statement string) (string, bool) {
	switch statement {
	case "trial-balance":
		var n narrowedReport
		var tb api.TrialBalance
		if json.Unmarshal(data, &n) != nil || len(n.Statement) == 0 || json.Unmarshal(n.Statement, &tb) != nil {
			return "", false
		}
		return renderTrialBalance(t, n.AsOf, n.Basis, n.Currency, tb), true
	case "profit-loss":
		var n narrowedReport
		var pl api.ProfitLoss
		if json.Unmarshal(data, &n) != nil || len(n.Statement) == 0 || json.Unmarshal(n.Statement, &pl) != nil {
			return "", false
		}
		return renderProfitLoss(t, n.PeriodStart, n.AsOf, n.Basis, n.Currency, pl), true
	case "balance-sheet":
		var n narrowedReport
		var bs api.BalanceSheet
		if json.Unmarshal(data, &n) != nil || len(n.Statement) == 0 || json.Unmarshal(n.Statement, &bs) != nil {
			return "", false
		}
		return renderBalanceSheet(t, n.AsOf, n.Basis, n.Currency, bs), true
	case "cash-flow":
		var cf api.CashFlow
		if json.Unmarshal(data, &cf) != nil || cf.AsOf == "" {
			return "", false
		}
		return renderCashFlow(t, cf), true
	case "general-ledger":
		var gl api.GeneralLedger
		if json.Unmarshal(data, &gl) != nil || gl.AsOf == "" {
			return "", false
		}
		return renderGeneralLedger(t, gl), true
	case "calendar":
		var cal api.ReportCalendar
		if json.Unmarshal(data, &cal) != nil || cal.FirstDate == "" {
			return "", false
		}
		return renderReportCalendar(t, cal), true
	case "largest":
		var lg api.Largest
		if json.Unmarshal(data, &lg) != nil || lg.AsOf == "" {
			return "", false
		}
		return renderReportLargest(t, lg), true
	case "variance":
		var vr api.VarianceReport
		if json.Unmarshal(data, &vr) != nil || vr.AsOf == "" {
			return "", false
		}
		return renderReportVariance(t, vr), true
	case "all":
		var core api.CoreReports
		if json.Unmarshal(data, &core) != nil || core.AsOf == "" {
			return "", false
		}
		parts := []string{
			renderProfitLoss(t, core.PeriodStart, core.AsOf, core.Basis, core.Currency, core.ProfitAndLoss),
			renderBalanceSheet(t, core.AsOf, core.Basis, core.Currency, core.BalanceSheet),
			renderTrialBalance(t, core.AsOf, core.Basis, core.Currency, core.TrialBalance),
		}
		return strings.Join(parts, "\n\n"), true
	}
	return "", false
}

func statementSubtitle(periodStart, asOf, basis, currency string) string {
	parts := []string{}
	if periodStart != "" && asOf != "" {
		parts = append(parts, periodStart+" to "+asOf)
	} else if asOf != "" {
		parts = append(parts, "As of "+asOf)
	}
	if basis != "" {
		parts = append(parts, basis+" basis")
	}
	if currency != "" {
		parts = append(parts, currency)
	}
	return strings.Join(parts, "  ")
}

func renderTrialBalance(t ledgerTheme, asOf, basis, currency string, tb api.TrialBalance) string {
	var b strings.Builder
	b.WriteString(t.title.Render("TRIAL BALANCE") + "  " + t.muted.Render(statementSubtitle("", asOf, basis, currency)) + "\n")
	if !tb.Balanced {
		b.WriteString(t.errorCell("Debits do not equal credits") + "\n")
	}
	headers := []string{"CODE", "ACCOUNT", "DEBIT", "CREDIT"}
	rightCols := map[int]bool{2: true, 3: true}
	rows := make([][]string, 0, len(tb.Rows)+2)
	for _, r := range tb.Rows {
		rows = append(rows, []string{cleanText(r.Code), shadowClip(r.Name, 38), formatMoney(r.Debit), formatMoney(r.Credit)})
	}
	if tb.RetainedEarnings != nil {
		rows = append(rows, []string{"", cleanText(tb.RetainedEarnings.Label), formatMoney(tb.RetainedEarnings.Debit), formatMoney(tb.RetainedEarnings.Credit)})
	}
	boldRows := map[int]bool{len(rows): true}
	rows = append(rows, []string{"", "Total", formatMoney(tb.Debit), formatMoney(tb.Credit)})
	b.WriteString(t.renderStatementTable(headers, rows, rightCols, boldRows))
	return b.String()
}

func renderStatementRows(t ledgerTheme, currency string, stmtRows []api.StatementRow, totals []api.StatementTotal) string {
	hasCompare := false
	hasShare := false
	for _, r := range stmtRows {
		if r.Comparative != nil {
			hasCompare = true
		}
		if r.Share != nil {
			hasShare = true
		}
	}
	amtHeader := "AMOUNT"
	if currency != "" {
		amtHeader = "AMOUNT, " + currency
	}
	headers := []string{"CODE", "ACCOUNT", amtHeader}
	rightCols := map[int]bool{2: true}
	if hasCompare {
		headers = append(headers, "PRIOR", "CHANGE")
		rightCols[len(headers)-2] = true
		rightCols[len(headers)-1] = true
	}
	if hasShare {
		headers = append(headers, "% INCOME")
		rightCols[len(headers)-1] = true
	}

	rows := make([][]string, 0, len(stmtRows)+len(totals))
	for _, r := range stmtRows {
		row := []string{cleanText(r.Code), shadowClip(r.Name, 38), formatMoney(r.Amount)}
		if hasCompare {
			prior, change := "-", "-"
			if r.Comparative != nil {
				prior = formatMoney(*r.Comparative)
			}
			if r.Change != nil {
				change = formatMoney(*r.Change)
			}
			row = append(row, prior, change)
		}
		if hasShare {
			share := "-"
			if r.Share != nil {
				share = *r.Share + "%"
			}
			row = append(row, share)
		}
		rows = append(rows, row)
	}
	boldRows := map[int]bool{}
	for _, tot := range totals {
		boldRows[len(rows)] = true
		row := []string{"", cleanText(tot.Label), formatMoney(tot.Amount)}
		if hasCompare {
			prior, change := "-", "-"
			if tot.Comparative != nil {
				prior = formatMoney(*tot.Comparative)
			}
			if tot.Change != nil {
				change = formatMoney(*tot.Change)
			}
			row = append(row, prior, change)
		}
		if hasShare {
			share := "-"
			if tot.Share != nil {
				share = *tot.Share + "%"
			}
			row = append(row, share)
		}
		rows = append(rows, row)
	}
	return t.renderStatementTable(headers, rows, rightCols, boldRows)
}

func renderProfitLoss(t ledgerTheme, periodStart, asOf, basis, currency string, pl api.ProfitLoss) string {
	var b strings.Builder
	b.WriteString(t.title.Render("PROFIT & LOSS") + "  " + t.muted.Render(statementSubtitle(periodStart, asOf, basis, currency)) + "\n")
	totals := pl.Totals
	if len(totals) == 0 {
		totals = []api.StatementTotal{
			{Label: "Total income", Amount: pl.Revenue},
			{Label: "Total expenses", Amount: pl.Expenses},
			{Label: "Net income", Amount: pl.NetIncome},
		}
	}
	b.WriteString(renderStatementRows(t, currency, pl.Rows, totals))
	return b.String()
}

func renderBalanceSheet(t ledgerTheme, asOf, basis, currency string, bs api.BalanceSheet) string {
	var b strings.Builder
	b.WriteString(t.title.Render("BALANCE SHEET") + "  " + t.muted.Render(statementSubtitle("", asOf, basis, currency)) + "\n")
	if !bs.Balanced {
		b.WriteString(t.errorCell("Accounting equation is out of balance ("+formatMoney(bs.Difference)+")") + "\n")
	}
	totals := bs.Totals
	if len(totals) == 0 {
		totals = []api.StatementTotal{
			{Label: "Total assets", Amount: bs.Assets},
			{Label: "Total liabilities", Amount: bs.Liabilities},
			{Label: "Total equity", Amount: bs.Equity},
		}
	}
	b.WriteString(renderStatementRows(t, currency, bs.Rows, totals))
	return b.String()
}

func renderCashFlow(t ledgerTheme, cf api.CashFlow) string {
	var b strings.Builder
	b.WriteString(t.title.Render("CASH FLOW") + "  " + t.muted.Render(statementSubtitle(cf.PeriodStart, cf.AsOf, cf.Basis, cf.Currency)) + "\n")
	if !cf.Available {
		reason := "Cash flow is not available for this book yet."
		if cf.Reason != nil && *cf.Reason != "" {
			reason = cleanText(*cf.Reason)
		}
		b.WriteString(t.attentionRule() + "\n" + t.attentionCell(reason))
		return b.String()
	}
	if cf.Ties != nil && !*cf.Ties {
		b.WriteString(t.errorCell("Cash flow does not tie to cash accounts") + "\n")
	}
	amtHeader := "AMOUNT"
	if cf.Currency != "" {
		amtHeader = "AMOUNT, " + cf.Currency
	}
	headers := []string{"ACTIVITY", amtHeader}
	rightCols := map[int]bool{1: true}
	rows := [][]string{}
	boldRows := map[int]bool{}
	for _, sec := range cf.Sections {
		rows = append(rows, []string{strings.ToUpper(cleanText(sec.Label)), ""})
		for _, line := range sec.Lines {
			rows = append(rows, []string{"  " + shadowClip(line.Label, 44), formatMoney(line.Amount)})
		}
		boldRows[len(rows)] = true
		rows = append(rows, []string{"Net " + strings.ToLower(cleanText(sec.Label)), formatMoney(sec.Total)})
	}
	if cf.NetChange != nil {
		boldRows[len(rows)] = true
		rows = append(rows, []string{"Net change in cash", formatMoney(*cf.NetChange)})
	}
	if cf.OpeningCash != nil {
		rows = append(rows, []string{"Cash at start of period", formatMoney(*cf.OpeningCash)})
	}
	if cf.ClosingCash != nil {
		boldRows[len(rows)] = true
		rows = append(rows, []string{"Cash at end of period", formatMoney(*cf.ClosingCash)})
	}
	b.WriteString(t.renderStatementTable(headers, rows, rightCols, boldRows))
	return b.String()
}

func renderGeneralLedger(t ledgerTheme, gl api.GeneralLedger) string {
	var b strings.Builder
	b.WriteString(t.title.Render("GENERAL LEDGER") + "  " + t.muted.Render(statementSubtitle(gl.PeriodStart, gl.AsOf, gl.Basis, gl.Currency)) + "\n")
	if len(gl.Lines) == 0 {
		b.WriteString(t.topRule() + "\n" + t.muted.Render("No posted lines in this period."))
		return b.String()
	}
	headers := []string{"DATE", "ACCOUNT", "NARRATION", "DEBIT", "CREDIT", "BALANCE"}
	rightCols := map[int]bool{3: true, 4: true, 5: true}
	descriptions := make([]*string, 0, len(gl.Lines))
	for _, line := range gl.Lines {
		descriptions = append(descriptions, line.Description)
	}
	described := anyLineDescription(descriptions)
	if described {
		headers = append(headers, "LINE DESCRIPTION")
	}
	rows := make([][]string, 0, len(gl.Lines))
	for _, line := range gl.Lines {
		row := []string{
			cleanText(line.Date),
			cleanText(line.AccountID),
			shadowClip(line.Narration, 32),
			formatMoney(line.Debit),
			formatMoney(line.Credit),
			formatMoney(line.RunningBalance),
		}
		if described {
			row = append(row, lineDescriptionCell(line.Description))
		}
		rows = append(rows, row)
	}
	b.WriteString(t.renderTable(headers, rows, rightCols, nil))
	if gl.Count > len(gl.Lines) {
		b.WriteString("\n" + t.muted.Render(fmt.Sprintf("Page %d  showing %d of %d lines", gl.Page, len(gl.Lines), gl.Count)))
	}
	return b.String()
}

func renderReportCalendar(t ledgerTheme, cal api.ReportCalendar) string {
	var b strings.Builder
	b.WriteString(t.renderKV("REPORT CALENDAR", string(cal.Basis)+" basis  "+cal.Currency, t.topRule(), [][2]string{
		{"Range", cleanText(cal.FirstDate + " to " + cal.LastDate)},
		{"Latest posting", optStr(cal.LatestPostingDate, "none")},
	}))
	if len(cal.FiscalYears) > 0 {
		rows := make([][]string, 0, len(cal.FiscalYears))
		for _, fy := range cal.FiscalYears {
			rows = append(rows, []string{fmt.Sprintf("%d", fy.Year), cleanText(fy.StartsOn), cleanText(fy.EndsOn)})
		}
		b.WriteString("\n\n" + t.renderTable([]string{"FISCAL YEAR", "STARTS", "ENDS"}, rows, nil, nil))
	}
	return b.String()
}

func renderReportLargest(t ledgerTheme, lg api.Largest) string {
	var b strings.Builder
	title := "LARGEST " + strings.ToUpper(string(lg.Kind))
	b.WriteString(t.title.Render(title) + "  " + t.muted.Render(statementSubtitle(lg.PeriodStart, lg.AsOf, "", lg.Currency)) + "\n")
	if len(lg.Rows) == 0 {
		b.WriteString(t.topRule() + "\n" + t.muted.Render("No matching entries in this period."))
		return b.String()
	}
	amtHeader := "AMOUNT"
	if lg.Currency != "" {
		amtHeader = "AMOUNT, " + lg.Currency
	}
	headers := []string{"#", "DATE", "ACCOUNT", "NARRATION", amtHeader}
	rightCols := map[int]bool{0: true, 4: true}
	rows := make([][]string, 0, len(lg.Rows))
	for _, r := range lg.Rows {
		acct := strings.TrimSpace(cleanText(r.Code) + " " + cleanText(r.Name))
		rows = append(rows, []string{
			fmt.Sprintf("%d", r.Rank),
			cleanText(r.Date),
			shadowClip(acct, 22),
			shadowClip(r.Narration, 32),
			formatMoney(r.Amount),
		})
	}
	b.WriteString(t.renderTable(headers, rows, rightCols, nil))
	return b.String()
}

func renderReportVariance(t ledgerTheme, vr api.VarianceReport) string {
	var b strings.Builder
	b.WriteString(t.title.Render("VARIANCE REVIEW") + "  " + t.muted.Render(statementSubtitle(vr.PeriodStart, vr.AsOf, string(vr.Basis), vr.Currency)) + "\n")
	if len(vr.Accounts) == 0 && len(vr.MissingPayees) == 0 && len(vr.UnusualBalances) == 0 {
		b.WriteString(t.topRule() + "\n" + t.muted.Render("No material variances found in this period."))
		return b.String()
	}
	if len(vr.Accounts) > 0 {
		headers := []string{"ACCOUNT", "CURRENT", "PRIOR", "CHANGE", "%"}
		rightCols := map[int]bool{1: true, 2: true, 3: true, 4: true}
		rows := make([][]string, 0, len(vr.Accounts))
		for _, acc := range vr.Accounts {
			pct := "-"
			if acc.ChangePercent != nil {
				pct = *acc.ChangePercent + "%"
			}
			rows = append(rows, []string{
				shadowClip(strings.TrimSpace(acc.Code+" "+acc.Name), 30),
				formatMoney(acc.Current),
				formatMoney(acc.Prior),
				formatMoney(acc.Change),
				pct,
			})
		}
		b.WriteString(t.renderTable(headers, rows, rightCols, nil))
	}
	if len(vr.UnusualBalances) > 0 {
		b.WriteString("\n" + t.attentionCell(fmt.Sprintf("%d unusual balance(s)", len(vr.UnusualBalances))))
	}
	if len(vr.MissingPayees) > 0 {
		b.WriteString("\n" + t.attentionCell(fmt.Sprintf("%d missing recurring payee(s)", len(vr.MissingPayees))))
	}
	return b.String()
}

// ---- workspaces / login / disconnect / status / agent ---------------------------------------

func renderWorkspacesText(t ledgerTheme, data json.RawMessage) (string, bool) {
	var payload struct {
		Workspaces []workspaceEntry `json:"workspaces"`
		Count      int              `json:"count"`
		Active     string           `json:"active"`
		Ambiguity  string           `json:"ambiguity"`
	}
	if err := json.Unmarshal(data, &payload); err != nil || payload.Workspaces == nil {
		return "", false
	}
	var b strings.Builder
	b.WriteString(t.title.Render("CONNECTED BUSINESSES") + "  " + t.muted.Render(fmt.Sprintf("%d", payload.Count)) + "\n")
	if payload.Ambiguity != "" {
		b.WriteString(t.attentionCell(cleanText(payload.Ambiguity)) + "\n")
	}
	if len(payload.Workspaces) == 0 {
		b.WriteString(t.topRule() + "\n" + t.muted.Render("No connected businesses yet. Run rastrata login or rastrata connect CODE."))
		return b.String(), true
	}
	headers := []string{"SELECTOR", "BUSINESS", "ENDPOINT", "FOLDER"}
	rows := make([][]string, 0, len(payload.Workspaces))
	for _, ws := range payload.Workspaces {
		sel := cleanText(ws.Selector)
		if ws.Active {
			sel = "* " + sel
		}
		name := cleanText(ws.Name)
		if name == "" {
			name = "Local service"
		}
		rows = append(rows, []string{
			sel,
			shadowClip(name, 28),
			cleanText(ws.Endpoint),
			shadowClip(shortHome(ws.Directory), 34),
		})
	}
	b.WriteString(t.renderTable(headers, rows, nil, nil))
	return b.String(), true
}

func renderConnectText(t ledgerTheme, data json.RawMessage) (string, bool) {
	var res connectResult
	if err := json.Unmarshal(data, &res); err != nil || !res.Connected {
		return "", false
	}
	where := "your books"
	if res.Workspace != nil && res.Workspace.Name != "" {
		where = cleanText(res.Workspace.Name)
	}
	var b strings.Builder
	b.WriteString(t.title.Render("Connected to "+where+".") + "\n")

	access := accessModeLabel(res.Permissions)
	if day := longDay(res.ExpiresAt); day != "" {
		access += " (expires " + day + ")"
	}
	b.WriteString(t.muted.Render("Access: ") + t.value.Render(access))

	if res.Alias != "" {
		b.WriteString("\n" + t.muted.Render("Alias: ") + t.value.Render(cleanText(res.Alias)))
	}
	if !res.Checked {
		b.WriteString("\n" + t.attentionCell("Could not verify yet; run rastrata agent status"))
	}
	var written []string
	for _, f := range res.Files {
		if f.Action == "created" || f.Action == "updated" {
			written = append(written, cleanText(f.Path))
		}
	}
	if len(written) > 0 {
		b.WriteString("\n" + t.muted.Render("Instructions: ") + t.value.Render(strings.Join(written, ", ")))
	}
	for _, note := range res.Notes {
		b.WriteString("\n" + t.muted.Render(cleanText(note)))
	}
	return b.String(), true
}

func renderDisconnectText(t ledgerTheme, data json.RawMessage) (string, bool) {
	var res struct {
		Removed   int    `json:"removed"`
		Selector  string `json:"selector"`
		Remaining int    `json:"remaining"`
	}
	if err := json.Unmarshal(data, &res); err != nil {
		return "", false
	}
	if res.Selector != "" {
		return t.title.Render("Disconnected "+cleanText(res.Selector)+".") + "  " + t.muted.Render(fmt.Sprintf("%d remaining", res.Remaining)), true
	}
	return t.title.Render(fmt.Sprintf("Disconnected %d business connection(s).", res.Removed)), true
}

func renderHostedStatusText(t ledgerTheme, data json.RawMessage) (string, bool) {
	var st hostedStatus
	if err := json.Unmarshal(data, &st); err != nil || st.Endpoint == "" {
		return "", false
	}
	return renderHostedStatusReport(t, st), true
}

func renderHostedStatusReport(t ledgerTheme, st hostedStatus) string {
	rule := t.topRule()
	state := "Connected"
	switch {
	case st.ErrorCode == "authentication_required" || (!st.Authenticated && st.Credential == "none"):
		rule = t.attentionRule()
		state = t.attentionCell("Not signed in")
	case !st.Reachable:
		rule = t.errorRule()
		state = t.errorCell("Unreachable")
	case !st.Authenticated:
		rule = t.attentionRule()
		state = t.attentionCell("Not signed in")
	}
	heading := "STATUS"
	subtitle := ""
	if st.Business != "" {
		heading = cleanText(st.Business)
		if st.Selector != "" && !strings.EqualFold(st.Selector, st.Business) {
			subtitle = cleanText(st.Selector)
		}
	}
	who := st.Principal
	if st.Label != "" {
		if st.Principal != "" {
			who = cleanText(st.Label) + " (" + st.Principal + ")"
		} else {
			who = cleanText(st.Label)
		}
	}
	pairs := [][2]string{
		{"Status", state},
		{"Endpoint", t.link(st.Endpoint)},
		{"Signed in as", who},
	}
	if st.Access != "" {
		pairs = append(pairs, [2]string{"Access", st.Access})
	}
	if day := longDay(st.ExpiresAt); day != "" {
		pairs = append(pairs, [2]string{"Expires", day})
	}
	if st.Authenticated && st.Billing != nil {
		billingURL := st.Billing.BillingURL
		if billingURL == "" {
			billingURL = strings.TrimRight(st.Endpoint, "/") + "/settings/billing"
		}
		switch st.Billing.State {
		case "trialing":
			if st.Billing.DaysLeft != nil && *st.Billing.DaysLeft <= 3 {
				days := *st.Billing.DaysLeft
				label := fmt.Sprintf("%d days left", days)
				if days == 1 {
					label = "Ends tomorrow"
				}
				pairs = append(pairs, [2]string{"Trial", t.attentionCell(label) + "  " + t.link(billingURL)})
			}
		case "read_only":
			pairs = append(pairs, [2]string{"Billing", t.attentionCell("View-only") + "  " + t.link(billingURL)})
		case "past_due":
			pairs = append(pairs, [2]string{"Billing", t.attentionCell("Payment failed") + "  " + t.link(billingURL)})
		}
	}
	var b strings.Builder
	b.WriteString(t.renderKV(heading, subtitle, rule, pairs))
	if !st.Authenticated {
		b.WriteString("\n\n" + t.muted.Render("Run rastrata login to sign in."))
	}
	return b.String()
}

func renderAgentStatusText(t ledgerTheme, data json.RawMessage) (string, bool) {
	var st serviceStatus
	if err := json.Unmarshal(data, &st); err != nil || st.Endpoint == "" {
		return "", false
	}
	rule := t.topRule()
	state := "Connected"
	switch {
	case !st.Reachable:
		rule = t.errorRule()
		state = t.errorCell("Unreachable")
	case !st.Authenticated:
		rule = t.attentionRule()
		state = t.attentionCell("Not authenticated (" + st.ErrorCode + ")")
	case st.OwnerAccess == "open":
		rule = t.attentionRule()
	}

	who := st.Principal
	if st.Label != "" {
		who = cleanText(st.Label) + " (" + st.Principal + ")"
	}
	pairs := [][2]string{
		{"Status", state},
		{"Endpoint", t.link(st.Endpoint)},
		{"Credential", st.Credential},
		{"Signed in as", who},
	}
	if len(st.Permissions) > 0 {
		pairs = append(pairs, [2]string{"Access", accessModeLabel(st.Permissions)})
	}
	if day := longDay(st.ExpiresAt); day != "" {
		pairs = append(pairs, [2]string{"Expires", day})
	}
	if st.OwnerAccess == "open" {
		pairs = append(pairs, [2]string{"Owner lock", t.attentionCell("Open (no owner key required)")})
	}
	var b strings.Builder
	b.WriteString(t.renderKV("AGENT STATUS", "", rule, pairs))
	for _, note := range st.Notes {
		b.WriteString("\n" + t.muted.Render(cleanText(note)))
	}
	return b.String(), true
}

func renderAgentInitText(t ledgerTheme, data json.RawMessage) (string, bool) {
	var payload struct {
		agentkit.Result
		Service serviceStatus `json:"service"`
	}
	if err := json.Unmarshal(data, &payload); err != nil || payload.Dir == "" {
		return "", false
	}
	var b strings.Builder
	sub := shortHome(payload.Dir)
	if payload.DryRun {
		sub += "  dry run"
	}
	b.WriteString(t.title.Render("AGENT INSTRUCTIONS") + "  " + t.muted.Render(sub) + "\n")
	if len(payload.Files) > 0 {
		rows := make([][]string, 0, len(payload.Files))
		attention := map[int]bool{}
		for i, f := range payload.Files {
			if f.Action == "skipped" {
				attention[i] = true
			}
			rows = append(rows, []string{cleanText(f.Agent), cleanText(f.Path), cleanText(f.Action)})
		}
		b.WriteString(t.renderTable([]string{"AGENT", "FILE", "ACTION"}, rows, nil, attention))
	} else {
		b.WriteString(t.topRule() + "\n" + t.muted.Render("No files written."))
	}
	for _, note := range payload.Notes {
		b.WriteString("\n" + t.muted.Render(cleanText(note)))
	}
	return b.String(), true
}
