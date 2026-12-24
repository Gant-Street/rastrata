package cli

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"strings"
	"testing"

	"github.com/Gant-Street/rastrata/apps/terminal/internal/api"
	"github.com/Gant-Street/rastrata/apps/terminal/internal/buildinfo"
)

func TestJSONFlagSetsFormatGivenAndVersionFlagsWork(t *testing.T) {
	opts, err := parse([]string{"status", "--json"})
	if err != nil {
		t.Fatal(err)
	}
	if opts.Format != "json" || !opts.FormatGiven {
		t.Fatalf("--json must set Format=json and FormatGiven=true, got %+v", opts)
	}

	wantVersion := "rastrata " + buildinfo.Version + " (" + api.Version + ")"
	for _, args := range [][]string{{"--version"}, {"-v"}, {"version"}} {
		var out, diag bytes.Buffer
		exit := Runner{Input: strings.NewReader(""), Output: &out, Diagnostics: &diag}.Run(context.Background(), args)
		if exit != 0 || strings.TrimSpace(out.String()) != wantVersion {
			t.Errorf("%v: exit=%d out=%q want=%q", args, exit, out.String(), wantVersion)
		}
	}

	// Subcommand --version N (used by rules and reconcile) stays untouched in Flags.
	reconcileOpts, err := parse([]string{"reconcile", "select", "rec_1", "--version", "7"})
	if err != nil {
		t.Fatal(err)
	}
	if reconcileOpts.Version || reconcileOpts.Flags["version"] != "7" {
		t.Fatalf("subcommand --version N broken: %+v", reconcileOpts)
	}
}

func TestRenderTextFormattersProduceCleanSwissLedgerTablesWithoutANSIOrMiddleDots(t *testing.T) {
	cases := []struct {
		name      string
		args      []string
		statement string
		raw       string
		want      []string
		isJSON    bool
	}{
		{
			name: "book",
			args: []string{"context"},
			raw:  `{"enabled":true,"bookId":"local-book","mode":"hosted","permissions":["read","draft"],"setup":{"name":"Larimer Studio LLC","currency":"USD","fiscalYear":2026,"periodModel":"monthly","basis":"cash","booksStartOn":"2026-01-01","accounts":[{"code":"1000","name":"Cash","role":"asset"}]},"head":{"sequence":"4","chainHash":"abc","bookRevision":"4"}}`,
			want: []string{"Larimer Studio LLC", "USD", "cash", "2026 (monthly)", "Prepare"},
		},
		{
			name: "accounts",
			args: []string{"accounts", "list"},
			raw:  `{"currency":"USD","configurationRevision":"1","suggestedEffectiveOn":"2026-01-01","accounts":[{"id":"1000","code":"1000","name":"Business Checking","role":"asset","parentId":null,"openedOn":"2026-01-01","closedOn":null,"balance":"12450.50"}]}`,
			want: []string{"CHART OF ACCOUNTS", "1000", "Business Checking", "12,450.50"},
		},
		{
			name: "inbox list",
			args: []string{"inbox", "list"},
			raw:  `{"items":[{"id":"it_1","status":"proposed","line":{"kind":"bank","provider":"csv","accountKey":"1000","rawIndex":0,"date":"2026-03-01","amount":"-42.10","currency":"USD","description":"Blue Bottle\u001b[31m Coffee"},"ledgerAccountId":"1000","batchId":"b_1","flags":[],"proposalCount":1,"ingestedAt":"2026-03-02T00:00:00Z"}],"count":1,"page":1,"pageSize":25,"counts":{"total":1,"new":0,"proposed":1,"drafted":0,"posted":0,"excluded":0,"toReview":1,"beforeCutover":0}}`,
			want: []string{"INBOX", "1 to review", "2026-03-01", "Blue Bottle", "-42.10 USD", "proposed"},
		},
		{
			name: "inbox summary",
			args: []string{"inbox", "summary"},
			raw:  `{"counts":{"total":10,"new":2,"proposed":1,"drafted":3,"posted":4,"excluded":0,"toReview":3,"beforeCutover":0},"sources":[{"provider":"plaid","accountKey":"checking","ledgerAccountId":"1000","startOn":"2026-01-01","counts":{"total":10,"new":2,"proposed":1,"drafted":3,"posted":4,"excluded":0,"toReview":3,"beforeCutover":0},"firstLineOn":"2026-01-02","lastLineOn":"2026-03-01","batches":1,"lastSubmittedAt":"2026-03-01T00:00:00Z"}],"unmapped":0,"oldestToReviewOn":"2026-02-15","lastSubmittedAt":"2026-03-01T00:00:00Z"}`,
			want: []string{"INBOX SUMMARY", "3 waiting for review", "plaid", "checking"},
		},
		{
			name: "inbox summary with Stripe payouts and Stripe not connected",
			args: []string{"inbox", "summary"},
			raw:  `{"counts":{"total":7,"new":7,"proposed":0,"drafted":0,"posted":0,"excluded":0,"toReview":7,"beforeCutover":0},"sources":[],"unmapped":0,"oldestToReviewOn":"2026-11-03","lastSubmittedAt":"2026-12-01T00:00:00Z","connectStripe":{"payouts":4}}`,
			want: []string{"INBOX SUMMARY", "7 waiting for review", "4 deposits look like Stripe payouts, and Stripe is not connected"},
		},
		{
			name:      "reports profit-loss",
			args:      []string{"reports", "profit-loss"},
			statement: "profit-loss",
			raw:       `{"asOf":"2026-03-31","periodStart":"2026-01-01","basis":"cash","currency":"USD","statement":{"rows":[{"accountId":"4000","code":"4000","name":"Consulting Revenue","role":"income","amount":"15000.00"}],"revenue":"15000.00","expenses":"3000.00","netIncome":"12000.00","totals":[{"key":"netIncome","label":"Net income","amount":"12000.00"}]}}`,
			want:      []string{"PROFIT & LOSS", "2026-01-01 to 2026-03-31", "Consulting Revenue", "15,000.00", "Net income", "12,000.00", "═"},
		},
		{
			name:      "reports profit-loss with cost of goods sold",
			args:      []string{"reports", "profit-loss"},
			statement: "profit-loss",
			raw: `{"asOf":"2026-03-31","periodStart":"2026-03-01","basis":"cash","currency":"USD","tagsRevision":"5","statement":{"rows":[` +
				`{"accountId":"4000","code":"4000","name":"Sales","role":"income","amount":"9750.00"},` +
				`{"accountId":"5000","code":"5000","name":"Cost of goods sold: Purchases","role":"expense","group":"costOfGoodsSold","amount":"4300.00"},` +
				`{"accountId":"6100","code":"6100","name":"Rent","role":"expense","amount":"2708.00"}],` +
				`"revenue":"9750.00","expenses":"7008.00","netIncome":"2742.00","totals":[` +
				`{"key":"income","label":"Total income","amount":"9750.00"},` +
				`{"key":"costOfGoodsSold","label":"Total cost of goods sold","amount":"4300.00"},` +
				`{"key":"grossProfit","label":"Gross profit","amount":"5450.00"},` +
				`{"key":"operatingExpenses","label":"Total expenses","amount":"2708.00"},` +
				`{"key":"expense","label":"Total cost of goods sold and expenses","amount":"7008.00"},` +
				`{"key":"revenue","label":"Total income and gains","amount":"9750.00"},` +
				`{"key":"netIncome","label":"Net income","amount":"2742.00"}]}}`,
			want: []string{"PROFIT & LOSS", "Cost of goods sold: Purchases", "Total cost of goods sold", "4,300.00", "Gross profit", "5,450.00", "Total expenses", "2,708.00", "Net income", "2,742.00"},
		},
		{
			name:      "reports trial-balance",
			args:      []string{"reports", "trial-balance"},
			statement: "trial-balance",
			raw:       `{"asOf":"2026-03-31","periodStart":"2026-01-01","basis":"accrual","currency":"USD","statement":{"rows":[{"accountId":"1000","code":"1000","name":"Cash","role":"asset","signedBalance":"1000.00","debit":"1000.00","credit":"0.00"}],"debit":"1000.00","credit":"1000.00","balanced":true,"fiscalYearStart":"2026-01-01","retainedEarnings":null}}`,
			want:      []string{"TRIAL BALANCE", "Cash", "1,000.00", "Total", "═"},
		},
		{
			name:      "reports general-ledger with a line's own description",
			args:      []string{"reports", "general-ledger"},
			statement: "general-ledger",
			raw:       `{"compilerVersion":"1","populationHash":"p","bookRevision":"3","postingSequence":"3","asOf":"2026-03-31","periodStart":"2026-01-01","currency":"USD","basis":"cash","fiscalYear":{"year":2026,"startsOn":"2026-01-01","endsOn":"2026-12-31"},"accounts":[],"count":2,"page":1,"pageSize":100,"lines":[{"accountId":"6110","journalId":"j1","postingId":"j1-0","date":"2026-03-31","narration":"March payroll","description":"Employer Social Security and Medicare","debit":"612.00","credit":"0.00","runningBalance":"612.00"},{"accountId":"1000","journalId":"j1","postingId":"j1-1","date":"2026-03-31","narration":"March payroll","debit":"0.00","credit":"612.00","runningBalance":"-612.00"}]}`,
			want:      []string{"GENERAL LEDGER", "March payroll", "LINE DESCRIPTION", "Employer Social", "Security and Medicare"},
		},
		{
			name:      "reports balance-sheet",
			args:      []string{"reports", "balance-sheet"},
			statement: "balance-sheet",
			raw:       `{"asOf":"2026-03-31","periodStart":"2026-01-01","basis":"accrual","currency":"USD","statement":{"rows":[{"accountId":"1000","code":"1000","name":"Cash","role":"asset","amount":"5000.00"}],"assets":"5000.00","liabilities":"0.00","equity":"5000.00","currentEarnings":"5000.00","balanced":true,"contributedEquity":"0.00","priorEarnings":"0.00","difference":"0.00","totals":[{"key":"assets","label":"Total assets","amount":"5000.00"}]}}`,
			want:      []string{"BALANCE SHEET", "Cash", "Total assets", "5,000.00"},
		},
		{
			name: "workspaces",
			args: []string{"workspaces"},
			raw:  `{"workspaces":[{"selector":"coffee","id":"wsp_1","name":"Front Range Coffee","endpoint":"https://app.rastrata.com","directory":"/work/coffee","connectedAt":"2026-01-01T00:00:00Z","active":true}],"count":1,"active":"coffee"}`,
			want: []string{"CONNECTED BUSINESSES", "* coffee", "Front Range Coffee", "https://app.rastrata.com"},
		},
		{
			name: "login",
			args: []string{"login"},
			raw:  `{"connected":true,"endpoint":"https://app.rastrata.com","directory":"/work/coffee","alias":"coffee","workspace":{"id":"wsp_1","name":"Front Range Coffee","slug":"front-range-coffee"},"name":"Agent on laptop","permissions":["read","draft"],"expiresAt":"2027-06-01T00:00:00Z","checked":true,"files":[{"agent":"claude","path":".claude/skills/rastrata/SKILL.md","action":"created"}],"notes":[]}`,
			want: []string{"Connected to Front Range Coffee.", "Access: Prepare (expires June 1, 2027)", "Alias: coffee", "SKILL.md"},
		},
		{
			name: "login auto",
			args: []string{"login"},
			raw:  `{"connected":true,"endpoint":"https://app.rastrata.com","directory":"/Users/ada","workspace":{"id":"wsp_1","name":"Willow Lane Studio","slug":"willow-lane-studio"},"name":"Agent on laptop","permissions":["read","draft","post","configure","correct","close"],"expiresAt":"2027-03-04T00:00:00Z","checked":true,"files":[],"notes":[]}`,
			want: []string{"Connected to Willow Lane Studio.", "Access: Auto (expires March 4, 2027)"},
		},
		{
			name: "agent status",
			args: []string{"agent", "status"},
			raw:  `{"endpoint":"https://app.rastrata.com","reachable":true,"authenticated":true,"credential":"connection","principal":"token","label":"Agent on laptop","permissions":["read","draft"],"ownerAccess":"key","notes":[]}`,
			want: []string{"AGENT STATUS", "Connected", "https://app.rastrata.com", "Signed in as", "Agent on laptop", "Prepare"},
		},
		{
			name: "disconnect",
			args: []string{"logout"},
			raw:  `{"removed":1,"selector":"coffee","workspace":"wsp_1","remaining":0}`,
			want: []string{"Disconnected coffee.", "0 remaining"},
		},
		{
			name: "whoami",
			args: []string{"whoami"},
			raw:  `{"business":"Front Range Coffee","selector":"coffee","endpoint":"https://app.rastrata.com","reachable":true,"authenticated":true,"credential":"connection","principal":"token","label":"Studio Mac","access":"Auto","expiresAt":"2027-06-01T00:00:00Z","notes":[]}`,
			want: []string{"Front Range Coffee", "Connected", "Signed in as", "Studio Mac", "Auto", "June 1, 2027"},
		},
		{
			name:      "reports calendar",
			args:      []string{"reports", "calendar"},
			statement: "calendar",
			raw:       `{"currency":"USD","basis":"cash","bookRevision":"5","firstDate":"2026-01-01","lastDate":"2026-12-31","latestPostingDate":"2026-03-15","fiscalYears":[{"year":2026,"startsOn":"2026-01-01","endsOn":"2026-12-31"}]}`,
			want:      []string{"REPORT CALENDAR", "2026-01-01 to 2026-12-31", "2026-03-15"},
		},
		{
			name:      "reports largest",
			args:      []string{"reports", "largest"},
			statement: "largest",
			raw:       `{"bookRevision":"5","postingSequence":"5","asOf":"2026-03-31","periodStart":"2026-01-01","currency":"USD","kind":"expense","limit":10,"count":1,"rows":[{"rank":1,"journalId":"jrn_1","date":"2026-02-10","narration":"Annual AWS","postingSequence":"3","accountId":"6200","code":"6200","name":"Hosting","accounts":2,"amount":"2400.00"}]}`,
			want:      []string{"LARGEST EXPENSE", "Annual AWS", "2,400.00"},
		},
		{
			name:      "reports variance",
			args:      []string{"reports", "variance"},
			statement: "variance",
			raw:       `{"compilerVersion":"1","populationHash":"h","bookRevision":"5","postingSequence":"5","asOf":"2026-03-31","periodStart":"2026-01-01","currency":"USD","basis":"cash","fiscalYear":{"year":2026,"startsOn":"2026-01-01","endsOn":"2026-12-31"},"comparison":null,"thresholds":{"minAmount":"250.00","minPercent":25},"accountCount":1,"accounts":[{"statement":"profitAndLoss","accountId":"6200","code":"6200","name":"Hosting","role":"expense","current":"1200.00","prior":"400.00","change":"800.00","changePercent":"200","kind":"increase","summary":"Up"}],"missingPayees":[],"unusualBalances":[],"warnings":[]}`,
			want:      []string{"VARIANCE REVIEW", "Hosting", "1,200.00", "200%"},
		},
		{
			name: "journal list",
			args: []string{"journal", "list"},
			raw:  `{"head":{"sequence":"2","chainHash":"a","bookRevision":"2"},"scope":{"asOf":"2026-03-31","revision":"2","populationHash":"p"},"context":{"currency":"USD"},"accounts":[],"entries":[{"id":"jrn_1","date":"2026-03-01","isoDate":"2026-03-01","reference":"REF1","description":"Office rent","amount":"1500.00","status":"Posted","lines":[],"debitTotal":"1500.00","creditTotal":"1500.00","history":[]}],"count":1,"page":1,"pageSize":25,"drafts":[],"corrections":[]}`,
			want: []string{"JOURNAL", "jrn_1", "Office rent", "1,500.00"},
		},
		{
			name: "journal get with a line's own description",
			args: []string{"journal", "get", "jrn_2"},
			raw:  `{"id":"jrn_2","kind":"standard","date":"2026-03-31","narration":"March payroll","recordedAt":"2026-03-31T12:00:00Z","postingSequence":"3","bookRevision":"3","viewedAtRevision":"3","currency":"USD","correction":null,"lines":[{"id":"jrn_2-0","accountId":"6110","account":"Payroll taxes","debit":"612.00","credit":"0.00","description":"Employer Social Security and Medicare"},{"id":"jrn_2-1","accountId":"1000","account":"Business checking","debit":"0.00","credit":"612.00"}]}`,
			want: []string{"JOURNAL ENTRY", "March payroll", "DESCRIPTION", "Employer Social Security and Medicare", "Business checking"},
		},
		{
			name: "drafts get with line descriptions and a file",
			args: []string{"drafts", "get", "dr_2"},
			raw:  `{"id":"dr_2","version":2,"status":"draft","data":{"date":"2026-04-22","reference":"OFFSITE-1","narration":"Team offsite","lines":[{"accountId":"6200","debit":"180.00","credit":"","description":"Venue for J. SMITH"},{"accountId":"1000","debit":"","credit":"180.00"}],"attachments":[{"sha256":"` + strings.Repeat("a", 64) + `","kind":"receipt","filename":"venue-receipt.pdf","mediaType":"application/pdf","size":42}]}}`,
			want: []string{"DRAFT", "Team offsite", "DESCRIPTION", "Venue for J. SMITH", "venue-receipt.pdf (receipt)"},
		},
		{
			name: "drafts list",
			args: []string{"drafts", "list"},
			raw:  `{"count":1,"page":1,"pageSize":25,"drafts":[{"id":"dr_1","version":1,"status":"draft","data":{"date":"2026-03-02","reference":"R1","narration":"Software","lines":[{"accountId":"6100","debit":"29.00","credit":""},{"accountId":"1000","debit":"","credit":"29.00"}]}}]}`,
			want: []string{"DRAFTS", "dr_1", "Software"},
		},
		{
			name: "periods list",
			args: []string{"periods", "list"},
			raw:  `{"bookRevision":"2","calendar":{"fiscalYearStartMonth":1,"periodModel":"monthly"},"periods":[{"id":"p1","label":"January 2026","startsOn":"2026-01-01","endsOn":"2026-01-31","status":"closed","fiscalYear":2026,"ordinal":1,"ended":true,"closeSuperseded":false,"beforeBooks":false,"empty":false,"supersedes":[],"alsoReopens":[]}],"history":[]}`,
			want: []string{"PERIODS", "January 2026", "closed"},
		},
		{
			name: "payees list",
			args: []string{"payees"},
			raw:  `{"payees":[{"id":"pay_1","version":1,"name":"GitHub","words":["github"],"defaultAccountId":null,"categoryAccountId":"6100","note":"","retired":false,"hasTaxDetails":false,"recordedAt":"2026-01-01T00:00:00Z","principal":"owner"}],"count":1,"page":1,"pageSize":25,"payeesRevision":"1","payeesHash":"h"}`,
			want: []string{"PAYEES", "GitHub", "github", "CATEGORY", "6100"},
		},
		{
			name: "rules list",
			args: []string{"rules", "list"},
			raw:  `{"rulesRevision":1,"count":1,"enabled":1,"rules":[{"id":"r1","status":"active","priority":1,"revision":1,"name":"GitHub","enabled":true,"accountIds":[],"match":"all","conditions":[],"groups":[],"action":{"kind":"categorize","accountId":"6100"},"createdBy":{"kind":"person"},"createdAt":"2026-01-01T00:00:00Z","updatedBy":{"kind":"person"},"updatedAt":"2026-01-01T00:00:00Z","problems":[]}]}`,
			want: []string{"RULES", "GitHub", "6100", "enabled"},
		},
		{
			name: "reconcile status",
			args: []string{"reconcile", "status"},
			raw:  `{"bookRevision":"5","accounts":[{"account":{"id":"1000","code":"1000","name":"Checking","role":"asset","normalSide":"debit"},"tracked":true,"lastReconciledDate":"2026-02-28","unclearedCount":2,"unclearedTotal":"100.00","bookBalance":"5000.00"}]}`,
			want: []string{"RECONCILIATION STATUS", "Checking", "2026-02-28", "5,000.00"},
		},
		{
			name: "tax checks",
			args: []string{"tax", "checks"},
			raw:  `{"taxYear":2026,"from":"2026-01-01","to":"2026-12-31","bookRevision":"5","checks":[{"key":"inbox","status":"attention","title":"Inbox","detail":"2 items waiting"}],"attention":1}`,
			want: []string{"TAX CHECKS", "1 need attention", "Inbox"},
		},
		{
			name: "stripe status",
			args: []string{"stripe", "status"},
			raw:  `{"configured":true,"bookCurrency":"USD","key":{"present":true},"roles":[],"history":[],"balance":{"unpaidCount":0,"ties":true,"stale":false,"explanation":"Ties"},"payouts":{"known":4,"booked":4,"waiting":0,"mismatched":0,"held":0,"reversed":0,"unmatched":0,"overdue":0},"held":{"count":0,"total":"0.00"}}`,
			want: []string{"STRIPE", "Configured", "4 of 4"},
		},
		{
			name: "plugin list",
			args: []string{"plugin", "list"},
			raw:  `{"plugins":[{"pluginId":"mercury","version":"1.0.0","name":"Mercury","description":"Bank","enabled":true,"ready":true,"domains":["api.mercury.com"],"authKind":"api_key","missingRoles":[],"installedAt":"2026-01-01T00:00:00Z","updatedAt":"2026-01-01T00:00:00Z"}]}`,
			want: []string{"INSTALLED PLUGINS", "mercury", "v1.0.0", "ready"},
		},
		{
			name: "inbox accept",
			args: []string{"inbox", "accept"},
			raw:  `{"results":[],"applied":5,"skipped":1,"failed":0,"remaining":0}`,
			want: []string{"INBOX ACCEPT", "Applied", "5"},
		},
		{
			name: "templates list",
			args: []string{"templates", "list"},
			raw:  `{"templates":[{"id":"llc-single","name":"Single-member LLC","description":"Standard","entity":"llc_single","taxFormName":"Schedule C"}],"addOns":[],"taxYears":[2026],"latestTaxYear":2026,"disclaimer":""}`,
			want: []string{"CHART TEMPLATES", "llc-single", "Single-member LLC"},
		},
		{
			name:   "generic call falls back to indented JSON",
			args:   []string{"call", "capabilities.get"},
			raw:    `{"operations":["book.get"]}`,
			want:   []string{`"operations"`, `"book.get"`},
			isJSON: true,
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			var out bytes.Buffer
			o := Options{Args: tc.args, Format: "text", FormatGiven: true}
			theme := newLedgerTheme(&out, o)
			got := renderTextResult(theme, o, json.RawMessage(tc.raw), tc.statement)
			if strings.Contains(got, "\x1b") {
				t.Fatalf("piped/buffer text output must contain zero ANSI escapes:\n%q", got)
			}
			if strings.Contains(got, "·") {
				t.Fatalf("text output must never use middle-dot separators:\n%s", got)
			}
			for _, w := range tc.want {
				if !strings.Contains(got, w) {
					t.Errorf("missing %q in:\n%s", w, got)
				}
			}
			if tc.isJSON && !json.Valid([]byte(got)) {
				t.Fatalf("expected valid indented JSON fallback, got:\n%s", got)
			}
		})
	}
}

func TestStyledThemeRespectsLightDarkNoColorAndDumbTerm(t *testing.T) {
	// Styled dark and light themes emit ANSI and never emit middle dots.
	for _, isDark := range []bool{true, false} {
		theme := buildLedgerTheme(true, isDark, 84)
		block := theme.renderKV("BOOK", "USD", theme.topRule(), [][2]string{
			{"Status", theme.attentionCell("3 to review")},
			{"Link", theme.link("https://app.rastrata.com")},
		})
		if !strings.Contains(block, "\x1b[") {
			t.Errorf("styled theme (isDark=%v) should include ANSI styling:\n%q", isDark, block)
		}
		if strings.Contains(block, "·") {
			t.Errorf("styled output must not use middle-dot separators")
		}
	}

	// NO_COLOR, --no-color, and TERM=dumb disable styling cleanly; FORCE_COLOR/CLICOLOR_FORCE enable it.
	t.Setenv("TERM", "xterm-256color")
	t.Setenv("FORCE_COLOR", "")
	t.Setenv("CLICOLOR_FORCE", "")
	t.Setenv("NO_COLOR", "1")
	if shouldStyle(io.Discard, Options{Format: "text", FormatGiven: true}) {
		t.Fatal("NO_COLOR must disable styling")
	}
	t.Setenv("NO_COLOR", "")
	if shouldStyle(io.Discard, Options{Format: "text", FormatGiven: true, NoColor: true}) {
		t.Fatal("--no-color must disable styling")
	}
	t.Setenv("FORCE_COLOR", "1")
	if !shouldStyle(io.Discard, Options{Format: "text", FormatGiven: true}) {
		t.Fatal("FORCE_COLOR=1 must enable styling")
	}
	if shouldStyle(io.Discard, Options{Format: "text", FormatGiven: true, NoColor: true}) {
		t.Fatal("--no-color must override FORCE_COLOR")
	}
	t.Setenv("FORCE_COLOR", "")
	t.Setenv("CLICOLOR_FORCE", "1")
	if !shouldStyle(io.Discard, Options{Format: "text", FormatGiven: true}) {
		t.Fatal("CLICOLOR_FORCE=1 must enable styling")
	}
	t.Setenv("CLICOLOR_FORCE", "")
	t.Setenv("TERM", "dumb")
	if shouldStyle(io.Discard, Options{Format: "text", FormatGiven: true}) {
		t.Fatal("TERM=dumb must disable styling")
	}

	// Instant env-based light/dark detection (never blocks on stdin raw mode).
	t.Setenv("RASTRATA_THEME", "light")
	if detectDarkBackground() {
		t.Fatal("RASTRATA_THEME=light must select light mode")
	}
	t.Setenv("RASTRATA_THEME", "dark")
	if !detectDarkBackground() {
		t.Fatal("RASTRATA_THEME=dark must select dark mode")
	}
	t.Setenv("RASTRATA_THEME", "")
	t.Setenv("COLORFGBG", "0;15")
	if detectDarkBackground() {
		t.Fatal("COLORFGBG=0;15 must select light mode")
	}
	t.Setenv("COLORFGBG", "15;0")
	if !detectDarkBackground() {
		t.Fatal("COLORFGBG=15;0 must select dark mode")
	}

	// Statement tables have ONE ━ header rule (no top rule) and ONE ═ bottom rule (no stacked ─ + ═).
	theme := buildLedgerTheme(false, true, 80)
	stmt := theme.renderStatementTable([]string{"CODE", "ACCOUNT", "AMOUNT"}, [][]string{
		{"4000", "Revenue", "1,000.00"},
		{"", "Net income", "1,000.00"},
	}, map[int]bool{2: true}, map[int]bool{1: true})
	lines := strings.Split(strings.TrimRight(stmt, "\n"), "\n")
	if strings.HasPrefix(lines[0], "━") {
		t.Fatalf("statement table must not emit a top rule above headers:\n%s", stmt)
	}
	if !strings.Contains(stmt, "━") || !strings.Contains(stmt, "═") || strings.Contains(stmt, "─") {
		t.Fatalf("statement table must have ━ header underline and ═ bottom rule with no stacked ─:\n%s", stmt)
	}
}

func TestRenderHostedStatusBillingHandoff(t *testing.T) {
	theme := buildLedgerTheme(false, true, 90)
	intPtr := func(v int) *int { return &v }
	base := hostedStatus{
		Business:      "Willow Lane Studio LLC",
		Endpoint:      "https://app.rastrata.com",
		Reachable:     true,
		Authenticated: true,
		Credential:    "connection",
		Principal:     "token",
		Access:        "Auto",
	}

	// Trial with > 3 days left stays completely quiet.
	quiet := base
	quiet.Billing = &api.BillingStanding{
		State:      "trialing",
		DaysLeft:   intPtr(12),
		BillingURL: "https://app.rastrata.com/settings/billing",
	}
	quietText := renderHostedStatusReport(theme, quiet)
	if strings.Contains(quietText, "Trial") || strings.Contains(quietText, "settings/billing") {
		t.Fatalf("trial with >3 days must stay silent:\n%s", quietText)
	}

	// Trial with <= 3 days left prints a quiet Trial line with clickable billing URL.
	urgent := base
	urgent.Billing = &api.BillingStanding{
		State:      "trialing",
		DaysLeft:   intPtr(2),
		BillingURL: "https://app.rastrata.com/settings/billing",
	}
	urgentText := renderHostedStatusReport(theme, urgent)
	if !strings.Contains(urgentText, "Trial") || !strings.Contains(urgentText, "2 days left") || !strings.Contains(urgentText, "https://app.rastrata.com/settings/billing") {
		t.Fatalf("trial <=3 days must print Trial line with billing URL:\n%s", urgentText)
	}

	// Read-only standing prints Billing View-only line with clickable URL, while JSON omits Billing completely.
	locked := base
	locked.Billing = &api.BillingStanding{
		State:      "read_only",
		ReadOnly:   true,
		BillingURL: "https://app.rastrata.com/settings/billing",
	}
	lockedText := renderHostedStatusReport(theme, locked)
	if !strings.Contains(lockedText, "Billing") || !strings.Contains(lockedText, "View-only") || !strings.Contains(lockedText, "https://app.rastrata.com/settings/billing") {
		t.Fatalf("read-only must print Billing View-only line with billing URL:\n%s", lockedText)
	}
	encoded, err := json.Marshal(locked)
	if err != nil {
		t.Fatalf("marshal hostedStatus: %v", err)
	}
	if strings.Contains(string(encoded), "settings/billing") || strings.Contains(string(encoded), "read_only") {
		t.Fatalf("--json hostedStatus output must omit billing handoff noise: %s", string(encoded))
	}
}
