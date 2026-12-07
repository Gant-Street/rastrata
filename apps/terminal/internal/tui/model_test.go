package tui

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"image/color"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"charm.land/bubbles/v2/spinner"
	tea "charm.land/bubbletea/v2"
	"github.com/Gant-Street/rastrata/apps/terminal/internal/api"
)

func keyMsg(text string) tea.KeyPressMsg {
	special := map[string]rune{
		"enter":     tea.KeyEnter,
		"esc":       tea.KeyEscape,
		"tab":       tea.KeyTab,
		"up":        tea.KeyUp,
		"down":      tea.KeyDown,
		"left":      tea.KeyLeft,
		"right":     tea.KeyRight,
		"backspace": tea.KeyBackspace,
		"f1":        tea.KeyF1,
		"f2":        tea.KeyF2,
	}
	if text == "shift+tab" {
		return tea.KeyPressMsg(tea.Key{Code: tea.KeyTab, Mod: tea.ModShift})
	}
	if code, exists := special[text]; exists {
		return tea.KeyPressMsg(tea.Key{Code: code})
	}
	if strings.HasPrefix(text, "ctrl+") {
		value := []rune(strings.TrimPrefix(text, "ctrl+"))[0]
		if text == "ctrl+enter" {
			value = tea.KeyEnter
		}
		return tea.KeyPressMsg(tea.Key{Code: value, Mod: tea.ModCtrl})
	}
	return tea.KeyPressMsg(tea.Key{Code: []rune(text)[0], Text: text})
}

// collectMessages executes a tea.Cmd (recursively unpacking tea.BatchMsg),
// skipping spinner tick delays so tests settle deterministically.
func collectMessages(cmd tea.Cmd) []tea.Msg {
	if cmd == nil {
		return nil
	}
	msg := cmd()
	if msg == nil {
		return nil
	}
	if batch, ok := msg.(tea.BatchMsg); ok {
		var out []tea.Msg
		for _, sub := range batch {
			out = append(out, collectMessages(sub)...)
		}
		return out
	}
	if _, isTick := msg.(spinner.TickMsg); isTick {
		return nil
	}
	return []tea.Msg{msg}
}

func settle(t *testing.T, m *Model, cmd tea.Cmd) {
	t.Helper()
	queue := collectMessages(cmd)
	for steps := 0; len(queue) > 0 && steps < 40; steps++ {
		msg := queue[0]
		queue = queue[1:]
		_, next := m.Update(msg)
		if next != nil {
			queue = append(queue, collectMessages(next)...)
		}
	}
	if m.Busy {
		t.Fatal("model failed to settle")
	}
	if strings.HasPrefix(m.Notice, "ERROR") {
		t.Fatal(m.Notice)
	}
}

func testModel(t *testing.T) *Model {
	t.Helper()
	client, err := api.New("http://127.0.0.1:4010", "local-book", t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	m := NewModel(context.Background(), client)
	m.NoColor = true
	m.syncTheme()
	return m
}

func TestEditorKeyboardPickerPasteAndFocus(t *testing.T) {
	m := testModel(t)
	m.Data.Book.Setup = &api.BookSetup{Name: "Example Co", Currency: "USD", FiscalYear: 2026}
	m.Data.Accounts.Accounts = []api.AccountRow{{ID: "1000", Code: "1000", Name: "Cash"}, {ID: "3000", Code: "3000", Name: "Capital"}}
	m.newJournal(nil)
	m.Form.focus(6)
	m.Update(keyMsg("ctrl+p"))
	if m.Mode != "picker" {
		t.Fatal("account picker did not open")
	}
	m.Update(tea.PasteMsg{Content: "1000"})
	m.Update(keyMsg("enter"))
	if m.Form.value(6) != "1000" || m.Form.Focus != 7 {
		t.Fatal("picker did not select exact ID and next field")
	}
	m.Update(tea.PasteMsg{Content: "1000.00"})
	if m.Form.value(7) != "1000.00" {
		t.Fatal("paste changed exact amount")
	}
	m.Update(keyMsg("ctrl+n"))
	if len(m.Form.Fields) != 15 {
		t.Fatal("new journal line missing")
	}
	m.Form.Fields[12].Input.SetValue("3000")
	m.Form.focus(9)
	m.Update(keyMsg("ctrl+d"))
	if len(m.Form.Fields) != 12 {
		t.Fatal("journal line removal failed")
	}
	if m.Form.value(9) != "3000" || m.Form.Fields[9].Label != "Line 2 account" || m.Form.Fields[9].Path != "input.data.lines[1].accountId" || m.Form.Fields[10].Path != "input.data.lines[1].debit" || m.Form.Fields[11].Path != "input.data.lines[1].credit" {
		t.Fatal("remaining journal line lost its data or validation paths")
	}
	m.Update(tea.WindowSizeMsg{Width: 40, Height: 20})
	if m.Form.Fields[m.Form.Focus].Input.Width() > 32 {
		t.Fatal("input failed to resize")
	}
	m.Update(keyMsg("f1"))
	if m.Mode != "help" {
		t.Fatal("keyboard help unavailable inside editor")
	}
	m.Update(keyMsg("esc"))
	if m.Mode != "form" {
		t.Fatal("help lost editor focus")
	}
	m.Update(keyMsg("esc"))
	if m.Mode != "leave" {
		t.Fatal("unsaved edits disappeared without confirmation")
	}
	m.Update(keyMsg("n"))
	if m.Mode != "form" {
		t.Fatal("cancel lost editor")
	}
}

func TestCancellationPreservesIdentityAndIgnoresLateResults(t *testing.T) {
	m := testModel(t)
	m.Mode = "review"
	id := api.NewOperationID()
	cmd := m.task("receipt", id, func(ctx context.Context) (any, error) {
		return api.MutationReceipt{Disposition: "committed", OperationID: id}, nil
	})
	old := m.Epoch
	m.Update(keyMsg("2"))
	if m.Area != areaHome {
		t.Fatal("pending mutation allowed dependent navigation")
	}
	m.Update(keyMsg("esc"))
	if m.Mode != "recovery" || m.LastOperationID != id || !strings.Contains(m.Notice, "unresolved") {
		t.Fatal("cancel falsely resolved a write")
	}
	for _, msg := range collectMessages(cmd) {
		m.Update(msg)
	}
	if m.Mode != "recovery" || m.Epoch == old {
		t.Fatal("late response replaced recovery state")
	}
	m.Update(keyMsg("o"))
	if m.Form.Kind != "status" || m.Form.value(0) != id {
		t.Fatal("original identity unavailable for inspection")
	}
}

func TestNoColorNarrowFinancialValuesAndUntrustedLabels(t *testing.T) {
	m := testModel(t)
	m.Data.Book.Setup = &api.BookSetup{Name: "Example Co\x1b]2;injected\x07", Currency: "USD", FiscalYear: 2026}
	m.Area = areaReports
	m.Statement = stmtTrialBalance
	rawAmount := "1000000000000000.01"
	formattedAmount := "$1,000,000,000,000,000.01"
	m.Data.Reports = api.CoreReports{
		AsOf:           "2026-01-31",
		Currency:       "USD",
		Basis:          "accrual",
		BookRevision:   "9007199254740993",
		PopulationHash: strings.Repeat("a", 64),
		TrialBalance: api.TrialBalance{
			Rows:     []api.ReportRow{{AccountID: "1000", Code: "1000", Name: "Cash\x1b[31m", Debit: rawAmount, Credit: "0.00"}},
			Debit:    rawAmount,
			Credit:   rawAmount,
			Balanced: true,
		},
	}

	m.Update(tea.WindowSizeMsg{Width: 40, Height: 20})
	v := m.View()
	view := v.Content
	if strings.ContainsAny(v.WindowTitle, "\x1b\x07") {
		t.Fatal("book label injected terminal title controls")
	}
	if strings.Contains(view, "\x1b") {
		t.Fatalf("NoColor narrow view leaked ANSI escape sequences: %q", view)
	}
	if !strings.Contains(view, formattedAmount) || !strings.Contains(view, "TOTAL Cr "+formattedAmount) {
		t.Fatalf("narrow view lost exact monetary precision:\n%s", view)
	}
	// Internal engine metadata and normal-state noise must NOT leak in primary views.
	if strings.Contains(view, "9007199254740993") || strings.Contains(view, m.Data.Reports.PopulationHash) {
		t.Fatalf("primary view leaked internal engine metadata:\n%s", view)
	}
	if strings.Contains(view, "Balanced: true") || strings.Contains(view, "local development") || strings.Contains(view, "\u00b7") {
		t.Fatalf("primary view leaked normal-state noise or prototype strings:\n%s", view)
	}

	// Wide NoColor table view must also produce zero ANSI escape sequences.
	m.Update(tea.WindowSizeMsg{Width: 110, Height: 30})
	wideView := m.View().Content
	if strings.Contains(wideView, "\x1b") {
		t.Fatalf("NoColor wide table view leaked ANSI escape sequences: %q", wideView)
	}
	if !strings.Contains(wideView, formattedAmount) {
		t.Fatalf("wide view lost exact monetary amount:\n%s", wideView)
	}

	// Explicit i Inspect overlay reveals full BookRevision and PopulationHash.
	m.Mode = "list"
	m.Update(keyMsg("i"))
	inspect := m.Detail.GetContent()
	if !strings.Contains(inspect, m.Data.Reports.PopulationHash) || !strings.Contains(inspect, "9007199254740993") {
		t.Fatalf("inspect overlay omitted full report identity:\n%s", inspect)
	}
}

func TestFormFieldErrorsRemainReadable(t *testing.T) {
	m := testModel(t)
	m.newJournal(nil)
	epoch := m.Epoch
	failure := m.Client.Failure("invalid_input", "Select an account", "", false)
	failure.Response.Error.Details = []api.FieldError{{Path: "input.data.lines[0].accountId", Message: "Expected account ID"}}
	m.Update(Result{Epoch: epoch, Err: failure})
	if m.Form.Focus != journalHeaderFields {
		t.Fatal("field error did not focus relevant input")
	}
	m.Update(keyMsg("f2"))
	if !strings.Contains(m.Detail.GetContent(), "input.data.lines[0].accountId") {
		t.Fatal("full field error not inspectable via F2")
	}
	// Portable 'e' shortcut outside text input also opens full error details.
	m.Update(keyMsg("esc"))
	m.Mode = "list"
	m.Update(keyMsg("e"))
	if m.Mode != "detail" || !strings.Contains(m.Detail.GetContent(), "input.data.lines[0].accountId") {
		t.Fatal("full field error not inspectable via portable e shortcut")
	}
}

func TestSwissLedgerThemeLightDarkAndNoColor(t *testing.T) {
	client, err := api.New("http://127.0.0.1:4010", "local-book", t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	m := NewModel(context.Background(), client)
	m.NoColor = false
	m.syncTheme()

	// Switch to dark background via Bubble Tea v2 BackgroundColorMsg.
	m.Update(tea.BackgroundColorMsg{Color: color.Black})
	if !m.IsDark || !m.Theme.IsDark {
		t.Fatal("dark BackgroundColorMsg did not switch theme to dark")
	}
	darkInk := m.Theme.Ink
	darkSelected := m.Theme.SelectedBg
	darkBlue := m.Theme.Blue
	darkRed := m.Theme.Red

	// Switch to light background via Bubble Tea v2 BackgroundColorMsg.
	m.Update(tea.BackgroundColorMsg{Color: color.White})
	if m.IsDark || m.Theme.IsDark {
		t.Fatal("light BackgroundColorMsg did not switch theme to light")
	}
	if m.Theme.Ink == darkInk || m.Theme.SelectedBg == darkSelected || m.Theme.Blue == darkBlue || m.Theme.Red == darkRed {
		t.Fatal("light/dark polarity switch did not update Swiss Ledger palette tokens")
	}
	// Verify Penguin Orange stays constant across themes.
	if m.Theme.Orange == nil || m.Theme.OrangeFg == nil {
		t.Fatal("Penguin Orange tokens missing")
	}

	// Render colored view and verify ANSI styles are emitted when NoColor is false.
	m.Data.Book.Setup = &api.BookSetup{Name: "Swiss Studio", Currency: "USD", FiscalYear: 2026}
	m.Data.Inbox.Counts.ToReview = 3
	colored := m.View().Content
	if !strings.Contains(colored, "\x1b") {
		t.Fatal("colored theme rendered without ANSI styling")
	}
	if !strings.Contains(colored, "3 to review") {
		t.Fatalf("Home view missing Penguin Orange attention count:\n%s", colored)
	}

	// Enabling NoColor suppresses every ANSI sequence across all 4 places.
	m.NoColor = true
	for area := 0; area < areaCount; area++ {
		m.Area = area
		plain := m.View().Content
		if strings.Contains(plain, "\x1b") {
			t.Fatalf("area %d leaked ANSI escape sequence under NoColor", area)
		}
	}
}

func TestDefaultAsOfUsesTodayAndClampsToCalendar(t *testing.T) {
	now := time.Date(2026, time.December, 4, 12, 0, 0, 0, time.UTC)

	// Multi-year book starting in 2000 with calendarThrough 2026 uses today, NOT 2000-01-31.
	through2026 := 2026
	multiYear := &api.BookSetup{Name: "Old Co", Currency: "USD", FiscalYear: 2000, CalendarThrough: &through2026}
	if got := defaultAsOf(multiYear, now); got != "2026-12-04" {
		t.Fatalf("expected 2026-12-04 for fiscalYear 2000 through 2026, got %q", got)
	}

	// Historical single-year book clamps cleanly to 2000-12-31.
	historical := &api.BookSetup{Name: "Archive Co", Currency: "USD", FiscalYear: 2000}
	if got := defaultAsOf(historical, now); got != "2000-12-31" {
		t.Fatalf("expected 2000-12-31 for historical single-year book, got %q", got)
	}

	// Future fiscal year clamps cleanly to 2027-01-01.
	future := &api.BookSetup{Name: "Future Co", Currency: "USD", FiscalYear: 2027}
	if got := defaultAsOf(future, now); got != "2027-01-01" {
		t.Fatalf("expected 2027-01-01 for future book, got %q", got)
	}

	// Report period presets produce exact calendar ranges.
	currentBook := &api.BookSetup{Name: "Now Co", Currency: "USD", FiscalYear: 2026}
	if from, asOf := reportPeriodRange(periodThisYear, currentBook, nil, "", now); from != nil || asOf != "2026-12-04" {
		t.Fatalf("This year range mismatch: from=%v asOf=%q", from, asOf)
	}
	if from, asOf := reportPeriodRange(periodThisMonth, currentBook, nil, "", now); from == nil || *from != "2026-12-01" || asOf != "2026-12-04" {
		t.Fatalf("This month range mismatch: from=%v asOf=%q", from, asOf)
	}
	if from, asOf := reportPeriodRange(periodLastMonth, currentBook, nil, "", now); from == nil || *from != "2026-11-01" || asOf != "2026-11-30" {
		t.Fatalf("Last month range mismatch: from=%v asOf=%q", from, asOf)
	}
}

func TestUnauthenticatedOnboarding(t *testing.T) {
	m := testModel(t)
	authErr := &api.Error{
		Status: 401,
		Response: api.Response{
			OK:    false,
			Error: &api.Failure{Code: "authentication_required", Message: "Credentials are required"},
		},
	}
	m.Update(Result{Epoch: m.Epoch, Kind: "reload", Err: authErr})
	if m.Mode != "unauthenticated" {
		t.Fatalf("expected unauthenticated mode on 401, got %q", m.Mode)
	}
	view := m.View().Content
	if !strings.Contains(view, "rastrata login") || !strings.Contains(view, "rastrata connect <CODE>") {
		t.Fatalf("onboarding missing sign-in commands:\n%s", view)
	}
	for _, forbidden := range []string{"local development", "No configured book", "bun run dev:api", "Create your local book", "\u00b7"} {
		if strings.Contains(view, forbidden) {
			t.Fatalf("onboarding leaked forbidden string %q:\n%s", forbidden, view)
		}
	}
}

func TestFourPlaceNavigationAndNoDevLeaks(t *testing.T) {
	m := testModel(t)
	basis := "cash"
	m.Data.Book.Setup = &api.BookSetup{Name: "Larimer Studio", Currency: "USD", FiscalYear: 2026, Basis: &basis}
	m.Data.Accounts = api.AccountList{
		Currency:              "USD",
		ConfigurationRevision: "rev-internal-42",
		Accounts: []api.AccountRow{
			{ID: "acct-uuid-1", Code: "1000", Name: "Checking", Role: "asset", Balance: "5411.40"},
			{ID: "acct-uuid-2", Code: "5000", Name: "Software", Role: "expense", Balance: "0.00"},
		},
	}
	m.Data.Inbox = api.InboxPage{
		Count:    1,
		Page:     1,
		PageSize: 25,
		Counts:   api.InboxCounts{ToReview: 1},
		Items: []api.InboxItem{
			{
				ID:     "item-1",
				Status: "proposed",
				Line:   api.InboxLine{Date: "2026-12-01", Description: "Acme Cloud", Amount: "-49.00", Currency: "USD"},
				Suggestion: &api.InboxSuggestion{
					ProposalID: "prop-1",
					Kind:       "categorize",
					Confidence: 95,
					Reason:     "Matched prior expense",
					Legs:       &[]api.InboxLeg{{AccountID: "acct-uuid-2", Amount: "49.00"}},
				},
			},
		},
	}
	m.Data.Reports = api.CoreReports{
		AsOf:           "2026-12-04",
		PeriodStart:    "2026-01-01",
		Currency:       "USD",
		Basis:          "cash",
		BookRevision:   "rev-99",
		PopulationHash: strings.Repeat("b", 64),
		ProfitAndLoss: api.ProfitLoss{
			Rows:      []api.StatementRow{{AccountID: "acct-uuid-2", Code: "5000", Name: "Software", Role: "expense", Amount: "49.00"}},
			Revenue:   "1200.00",
			Expenses:  "49.00",
			NetIncome: "1151.00",
		},
		BalanceSheet: api.BalanceSheet{
			Rows:       []api.StatementRow{{AccountID: "acct-uuid-1", Code: "1000", Name: "Checking", Role: "asset", Amount: "5411.40"}},
			Assets:     "5411.40",
			Balanced:   false,
			Difference: "10.00",
		},
	}
	openingCash := "4260.40"
	netChange := "1151.00"
	closingCash := "5411.40"
	ties := true
	m.Data.CashFlow = &api.CashFlow{
		Available:   true,
		OpeningCash: &openingCash,
		NetChange:   &netChange,
		ClosingCash: &closingCash,
		Ties:        &ties,
		Sections: []api.CashFlowSection{
			{Key: "operating", Label: "Operating activities", Total: "1151.00", Lines: []api.CashFlowLine{{Label: "Net income", Amount: "1151.00"}}},
		},
	}

	// Verify Home view KPI strip, business name, currency, basis, and orange attention badge.
	home := m.View().Content
	for _, want := range []string{"Larimer Studio", "USD  Cash", "CASH", "MONEY IN", "MONEY OUT", "NET PROFIT", "$5,411.40", "$1,200.00", "1 to review"} {
		if !strings.Contains(home, want) {
			t.Fatalf("Home view missing %q:\n%s", want, home)
		}
	}

	// Quick jump Enter from Home (when attention banner is selected) opens Transactions -> For review instantaneously (not busy).
	m.Update(keyMsg("enter"))
	if m.Busy || m.Area != areaTransactions || m.TxView != txForReview {
		t.Fatalf("Home Enter did not jump instantaneously to Transactions/For review: busy=%v area=%d txView=%d", m.Busy, m.Area, m.TxView)
	}
	txView := m.View().Content
	if !strings.Contains(txView, "Acme Cloud") || !strings.Contains(txView, "5000 Software") {
		t.Fatalf("For review missing merchant or resolved suggested category:\n%s", txView)
	}

	// Tab cycling covers all 4 places instantaneously.
	m.Update(keyMsg("tab"))
	if m.Busy || m.Area != areaAccounts {
		t.Fatal("Tab did not switch instantaneously to Accounts")
	}
	acctsView := m.View().Content
	if strings.Contains(acctsView, "rev-internal-42") || strings.Contains(acctsView, "acct-uuid-1") || strings.Contains(acctsView, "Status") {
		t.Fatalf("Accounts view leaked internal metadata or normal open status column:\n%s", acctsView)
	}

	// Reports tab shows P&L, Balance Sheet (with UNBALANCED warning!), Cash Flow, Trial Balance.
	m.Update(keyMsg("4"))
	if m.Busy || m.Area != areaReports || m.Statement != stmtProfitAndLoss {
		t.Fatal("4 did not open Reports on Profit & Loss")
	}
	plView := m.View().Content
	if !strings.Contains(plView, "PROFIT & LOSS") || !strings.Contains(plView, "$1,151.00") {
		t.Fatalf("Profit & Loss missing expected content:\n%s", plView)
	}

	m.Update(keyMsg("t")) // Balance Sheet (unbalanced!)
	bsView := m.View().Content
	if !strings.Contains(bsView, "UNBALANCED") {
		t.Fatalf("unbalanced Balance Sheet omitted warning:\n%s", bsView)
	}

	m.Update(keyMsg("t")) // Cash Flow
	cfView := m.View().Content
	if !strings.Contains(cfView, "OPERATING ACTIVITIES") || !strings.Contains(cfView, "CLOSING CASH") {
		t.Fatalf("Cash Flow missing sections or closing cash:\n%s", cfView)
	}

	// Assert zero prototype strings or middle dots across every place.
	for _, view := range []string{home, txView, acctsView, plView, bsView, cfView} {
		for _, forbidden := range []string{"local development", "bun run dev:api", "No hosted auth", "Balanced: true", "\u00b7"} {
			if strings.Contains(view, forbidden) {
				t.Fatalf("view leaked forbidden text %q:\n%s", forbidden, view)
			}
		}
	}
}

func TestMouseNavigationPeriodsAndViewportFit(t *testing.T) {
	m := testModel(t)
	basis := "accrual"
	m.Data.Book.Setup = &api.BookSetup{Name: "Viewport Co", Currency: "USD", FiscalYear: 2026, Basis: &basis}
	m.Data.Accounts.Accounts = []api.AccountRow{
		{ID: "1000", Code: "1000", Name: "Cash", Role: "asset", Balance: "2500.00"},
		{ID: "4000", Code: "4000", Name: "Revenue", Role: "income", Balance: "2500.00"},
	}
	m.Data.Periods.Periods = []api.PeriodRow{
		{ID: "period-01", Label: "2026-01", StartsOn: "2026-01-01", EndsOn: "2026-01-31", Status: "closed"},
		{ID: "period-02", Label: "2026-02", StartsOn: "2026-02-01", EndsOn: "2026-02-28", Status: "open"},
	}
	m.Data.Reports = api.CoreReports{
		AsOf:        "2026-12-04",
		PeriodStart: "2026-01-01",
		Currency:    "USD",
		Basis:       "accrual",
		ProfitAndLoss: api.ProfitLoss{
			Rows:      []api.StatementRow{{AccountID: "4000", Code: "4000", Name: "Revenue", Role: "income", Amount: "2500.00"}},
			Revenue:   "2500.00",
			Expenses:  "0.00",
			NetIncome: "2500.00",
		},
	}

	// Render at 110x30 and verify native text selection is preserved (MouseModeNone).
	m.Update(tea.WindowSizeMsg{Width: 110, Height: 30})
	firstView := m.View()
	if firstView.MouseMode != tea.MouseModeNone {
		t.Fatalf("expected MouseModeNone to preserve native terminal text selection, got %v", firstView.MouseMode)
	}
	if lines := strings.Count(firstView.Content, "\n") + 1; lines != 30 {
		t.Fatalf("expected 30 lines at 110x30, got %d", lines)
	}
	// Switch to Reports via shortcut 4.
	m.Update(keyMsg("4"))
	if m.Area != areaReports {
		t.Fatalf("key 4 did not switch to Reports: area=%d", m.Area)
	}

	// Mouse wheel moves cursor in list mode without blocking.
	m.Area = areaAccounts
	m.Update(tea.MouseWheelMsg{Button: tea.MouseWheelDown})
	if m.Cursor[areaAccounts] != 1 {
		t.Fatalf("mouse wheel down did not advance cursor: %d", m.Cursor[areaAccounts])
	}

	// Pressing p opens Fiscal Periods overlay; open periods omit normal OPEN badge while closed periods show Closed.
	m.Update(keyMsg("p"))
	if m.Mode != "periods" {
		t.Fatalf("p did not open periods overlay: mode=%q", m.Mode)
	}
	periodsOut := m.View().Content
	if !strings.Contains(periodsOut, "Closed") || strings.Contains(periodsOut, "OPEN") {
		t.Fatalf("periods view should show Closed and omit OPEN normal badge:\n%s", periodsOut)
	}
	m.Update(keyMsg("esc"))
	if m.Mode != "list" {
		t.Fatal("esc did not return from periods overlay")
	}

	// Verify exact viewport height fit across all 4 places at 40x20.
	m.Update(tea.WindowSizeMsg{Width: 40, Height: 20})
	for area := 0; area < areaCount; area++ {
		m.Area = area
		out := m.View().Content
		if lines := strings.Count(out, "\n") + 1; lines != 20 {
			t.Fatalf("area %d rendered %d lines at 40x20:\n%s", area, lines, out)
		}
	}
}

func TestReadOnlyPermissionsDisableWriteShortcuts(t *testing.T) {
	m := testModel(t)
	m.Data.Book.Setup = &api.BookSetup{Name: "Audit Co", Currency: "USD", FiscalYear: 2026}
	m.Data.Book.Permissions = []string{"read"}
	m.Data.Accounts.Accounts = []api.AccountRow{{ID: "1000", Code: "1000", Name: "Cash", Role: "asset", Balance: "100.00"}}

	if !m.isReadOnly() || m.can("draft") || m.can("configure") || m.can("post") || m.can("close") {
		t.Fatal("read-only permissions were not enforced")
	}

	// Header shows Read-only badge and write keys do not open forms.
	if !strings.Contains(m.View().Content, "Read-only") {
		t.Fatal("header missing Read-only indicator")
	}
	m.Area = areaAccounts
	m.Update(keyMsg("n"))
	m.Update(keyMsg("c"))
	m.Update(keyMsg("x"))
	if m.Mode != "list" || m.Form != nil {
		t.Fatal("read-only token opened write form on Accounts")
	}
	m.Area = areaTransactions
	m.Update(keyMsg("n"))
	if m.Mode != "list" || m.Form != nil {
		t.Fatal("read-only token opened draft editor on Transactions")
	}
}

func TestBusyShowsSpinnerAndIndeterminateProgressBar(t *testing.T) {
	m := testModel(t)
	m.Data.Book.Setup = &api.BookSetup{Name: "Busy Co", Currency: "USD", FiscalYear: 2026}
	m.Busy = true
	m.BusyLabel = "Loading book"

	v := m.View()
	if v.MouseMode != tea.MouseModeNone {
		t.Fatal("View should leave MouseModeNone for native terminal text selection")
	}
	if v.ProgressBar == nil || v.ProgressBar.State != tea.ProgressBarIndeterminate {
		t.Fatal("busy View did not set indeterminate ProgressBar")
	}
	if strings.Contains(v.Content, "WAITING") {
		t.Fatalf("busy view still shows legacy static WAITING text:\n%s", v.Content)
	}
	if !strings.Contains(v.Content, "Loading book") {
		t.Fatalf("busy view missing spinner status label:\n%s", v.Content)
	}
}

func realClient(t *testing.T) *api.Client {
	t.Helper()
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	port := listener.Addr().(*net.TCPAddr).Port
	listener.Close()
	command := exec.Command("bun", "apps/api/src/main.ts")
	command.Dir = "../../../.."
	command.Env = append(os.Environ(), "RASTRATA_LOCAL_DEV=1", fmt.Sprintf("RASTRATA_API_PORT=%d", port), "RASTRATA_LOCAL_DB="+filepath.Join(t.TempDir(), "book.sqlite"))
	var stderrBuf bytes.Buffer
	command.Stdout = io.Discard
	command.Stderr = &stderrBuf
	if err := command.Start(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if runtime.GOOS == "windows" {
			_ = command.Process.Kill()
		} else {
			_ = command.Process.Signal(os.Interrupt)
		}
		_ = command.Wait()
	})
	endpoint := fmt.Sprintf("http://127.0.0.1:%d", port)
	ready := false
	probe := http.Client{Timeout: time.Second}
	for i := 0; i < 200; i++ {
		response, err := probe.Get(endpoint + "/health")
		if err == nil {
			response.Body.Close()
			if response.StatusCode == 200 {
				ready = true
				break
			}
		}
		time.Sleep(50 * time.Millisecond)
	}
	if !ready {
		t.Fatalf("independent local API failed to start: %s", strings.TrimSpace(stderrBuf.String()))
	}
	client, err := api.New(endpoint, "local-book", t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { client.HTTP.CloseIdleConnections() })
	return client
}

func TestTUIWorkflowsUseRealServiceAndKnownFigures(t *testing.T) {
	client := realClient(t)
	m := NewModel(context.Background(), client)
	m.NoColor = true
	m.syncTheme()
	settle(t, m, m.Init())
	if m.Form == nil || m.Form.Kind != "setup" {
		t.Fatal("fresh book setup missing")
	}
	m.Form.Fields[0].Input.SetValue("TUI Co")
	m.Form.Fields[3].Input.SetValue("2026-01-01")
	settle(t, m, m.submitForm())
	// Create a checking account (US templates intentionally omit bank accounts until added or imported).
	m.accountForm(nil, false)
	m.Form.Fields[0].Input.SetValue("1000")
	m.Form.Fields[1].Input.SetValue("Cash")
	m.Form.Fields[2].Input.SetValue("asset")
	m.Form.Fields[4].Input.SetValue("2026-01-01")
	settle(t, m, m.submitForm())
	settle(t, m, m.commit())
	journal := func(reference, debitID, creditID, amount string) string {
		t.Helper()
		data := api.JournalDraftData{
			Date:      "2026-01-15",
			Reference: reference,
			Narration: reference,
			Lines:     []api.JournalLine{{AccountID: debitID, Debit: amount, Credit: ""}, {AccountID: creditID, Debit: "", Credit: amount}},
		}
		m.Area = areaTransactions
		m.newJournal(&data)
		settle(t, m, m.saveDraft(true))
		if m.Mode != "review" || m.Plan == nil || !m.Plan.Valid {
			t.Fatal("valid journal did not reach review")
		}
		id := m.Form.DraftID
		before, err := client.ReportsGet(context.Background(), api.ReportsInput{AsOf: "2026-01-31"}, "")
		if err != nil {
			t.Fatal(err)
		}
		if reference == "OPEN" && before.BalanceSheet.Assets != "0.00" {
			t.Fatal("preview posted accounting effects")
		}
		settle(t, m, m.commit())
		if !strings.HasPrefix(m.Notice, "Recorded") {
			t.Fatalf("durable receipt disappeared: %q", m.Notice)
		}
		return id
	}
	journal("OPEN", "1000", "3000", "1000.00")
	journal("SALE", "1000", "4000", "200.00")
	expense := journal("EXPENSE", "5000", "1000", "50.00")
	if m.Data.Reports.BalanceSheet.Assets != "1150.00" || m.Data.Reports.ProfitAndLoss.NetIncome != "150.00" || m.Data.Reports.TrialBalance.Debit != "1200.00" {
		t.Fatalf("TUI figures differ from independent expected accounting: assets=%s net=%s tb=%s",
			m.Data.Reports.BalanceSheet.Assets, m.Data.Reports.ProfitAndLoss.NetIncome, m.Data.Reports.TrialBalance.Debit)
	}
	settle(t, m, m.activity("1000", 1))
	scope := *m.Data.Activity
	if scope.ClosingBalance != "1150.00" {
		t.Fatal("running ledger balance incorrect")
	}
	settle(t, m, m.journal(expense, true))
	if strings.Contains(m.Detail.GetContent(), "viewed at revision") || strings.Contains(m.Detail.GetContent(), "Posted at revision") {
		t.Fatalf("primary journal detail leaked revision jargon:\n%s", m.Detail.GetContent())
	}
	if !strings.Contains(m.inspectContent(), scope.Revision) {
		t.Fatalf("journal lost pinned scope in Inspect:\n%s", m.inspectContent())
	}
	m.reverseForm(expense)
	m.Form.Fields[0].Input.SetValue("2026-01-17")
	m.Form.Fields[1].Input.SetValue("Entered in error")
	settle(t, m, m.submitForm())
	settle(t, m, m.commit())
	if m.Data.Reports.BalanceSheet.Assets != "1200.00" || m.Data.Reports.ProfitAndLoss.NetIncome != "200.00" {
		t.Fatal("immutable correction incorrect")
	}
	// The initial population remains available after the correction.
	pinned, err := client.ActivityGet(context.Background(), api.ActivityInput{
		AccountID:      "1000",
		AsOf:           scope.AsOf,
		Revision:       &scope.Revision,
		PopulationHash: &scope.PopulationHash,
		From:           scope.From,
		To:             scope.To,
	}, "")
	if err != nil || pinned.ClosingBalance != "1150.00" {
		t.Fatal("old population changed")
	}
	beforeCount := len(m.Data.Accounts.Accounts)
	m.accountForm(nil, false)
	m.Form.Fields[0].Input.SetValue("6999")
	m.Form.Fields[1].Input.SetValue("Special supplies")
	settle(t, m, m.submitForm())
	settle(t, m, m.commit())
	if len(m.Data.Accounts.Accounts) != beforeCount+1 {
		t.Fatalf("account creation missing: got %d want %d", len(m.Data.Accounts.Accounts), beforeCount+1)
	}
	janIdx := -1
	for i, p := range m.Data.Periods.Periods {
		if p.StartsOn == "2026-01-01" {
			janIdx = i
			break
		}
	}
	if janIdx < 0 {
		t.Fatal("2026-01 period not found")
	}
	m.periodForm(m.Data.Periods.Periods[janIdx])
	m.Form.Fields[1].Input.SetValue("Reviewed January")
	settle(t, m, m.submitForm())
	if m.Plan.Effects.Periods[0].ReportPopulationHash == nil {
		t.Fatal("close review omitted report package")
	}
	settle(t, m, m.commit())
	if m.Data.Periods.Periods[janIdx].Status != "closed" {
		t.Fatal("period did not close")
	}
	data := api.JournalDraftData{
		Date:      "2026-01-15",
		Reference: "LATE",
		Narration: "Late evidence",
		Lines:     []api.JournalLine{{AccountID: "1000", Debit: "1.00", Credit: ""}, {AccountID: "3000", Debit: "", Credit: "1.00"}},
	}
	m.newJournal(&data)
	settle(t, m, m.saveDraft(true))
	if m.Plan.Valid {
		t.Fatal("closed-period preparation admitted")
	}
	if m.commit() != nil {
		t.Fatal("invalid TUI plan submitted")
	}
	m.Mode = "list"
	m.periodForm(m.Data.Periods.Periods[janIdx])
	m.Form.Fields[1].Input.SetValue("Late evidence review")
	settle(t, m, m.submitForm())
	settle(t, m, m.commit())
	if m.Data.Periods.Periods[janIdx].Status != "open" {
		t.Fatal("period did not reopen")
	}
	// One executable's CLI can inspect the same service and population.
	report, err := client.ReportsGet(context.Background(), api.ReportsInput{AsOf: "2026-01-31"}, "")
	if err != nil {
		t.Fatal(err)
	}
	raw, _ := json.Marshal(report)
	if !strings.Contains(string(raw), `"assets":"1200.00"`) {
		t.Fatal("shared client changed amount transport")
	}
}

func TestRejectedDraftRecoversThroughKeyboardAndRequiresNewReview(t *testing.T) {
	client := realClient(t)
	ctx := context.Background()
	_, err := client.BookSetup(ctx, api.BookSetup{
		Name:        "Recovery Co",
		Currency:    "USD",
		FiscalYear:  2026,
		PeriodModel: "monthly",
		Accounts:    []api.InitialAccount{{Code: "1000", Name: "Cash", Role: "asset"}, {Code: "3000", Name: "Capital", Role: "equity"}},
	}, api.NewOperationID())
	if err != nil {
		t.Fatal(err)
	}
	m := NewModel(ctx, client)
	m.NoColor = true
	m.syncTheme()
	settle(t, m, m.Init())
	data := api.JournalDraftData{
		Date:      "2026-01-15",
		Reference: "RECOVER",
		Narration: "Owner contribution",
		Lines:     []api.JournalLine{{AccountID: "1000", Debit: "1000.00"}, {AccountID: "3000", Credit: "1000.00"}},
	}
	m.newJournal(&data)
	settle(t, m, m.saveDraft(true))
	original := *m.Plan
	draftID := m.Form.DraftID
	account, err := client.AccountsPrepareCreate(ctx, api.AccountCreateInput{Code: "1100", Name: "Savings", Role: "asset", EffectiveOn: "2026-01-01"}, api.NewOperationID())
	if err != nil {
		t.Fatal(err)
	}
	if _, err := client.OperationsCommit(ctx, api.CommitInput{PlanID: account.PlanID, PlanHash: account.PlanHash}, account.PlanID); err != nil {
		t.Fatal(err)
	}
	settle(t, m, m.commit())
	if !strings.HasPrefix(m.Notice, "REJECTED") {
		t.Fatal("stale plan was not rejected")
	}
	m.Area, m.Mode, m.TxView = areaTransactions, "list", txDrafts
	settle(t, m, m.openSelected())
	if m.Mode != "detail" || m.DraftReadStatus != "rejected" {
		t.Fatal("rejected draft is not inspectable")
	}
	_, command := m.Update(keyMsg("r"))
	settle(t, m, command)
	if m.Mode != "form" || m.Form.DraftID != draftID || m.Form.Version != 2 || m.Plan != nil {
		t.Fatal("recovery lost the same draft or silently kept the old review")
	}
	if m.Data.Reports.BalanceSheet.Assets != "0.00" {
		t.Fatal("recovery changed balances")
	}
	settle(t, m, m.saveDraft(true))
	if m.Mode != "review" || !m.Plan.Valid || m.Plan.PlanID == original.PlanID {
		t.Fatal("recovered draft lacks a new review")
	}
	settle(t, m, m.commit())
	if m.Data.Reports.BalanceSheet.Assets != "1000.00" || len(m.Data.Journal.Entries) != 1 {
		t.Fatal("recovered posting has wrong effects")
	}
	old, err := client.OperationsCommit(ctx, api.CommitInput{PlanID: original.PlanID, PlanHash: original.PlanHash}, original.PlanID)
	if err != nil || old.Disposition != "rejected" {
		t.Fatal("old rejection changed")
	}
	draft, err := client.DraftsGet(ctx, api.DraftIdInput{DraftID: draftID}, "")
	if err != nil || draft.Status != "posted" || draft.RecoveredFromOperationID == nil || *draft.RecoveredFromOperationID != original.PlanID {
		t.Fatal("old retry corrupted the recovered draft")
	}
}

func TestResumedApplicationWriteLeavesRecoveryAndRefreshesCurrentDrafts(t *testing.T) {
	m := testModel(t)
	m.Mode, m.RecoverMode = "recovery", "form"
	m.Form = journalForm(api.JournalDraftData{}, "draft", 1)
	m.Plan = &api.PreparedOperation{PlanID: api.NewOperationID(), Valid: true}
	draft := api.SavedDraft{ID: "draft", Version: 2, Status: "draft"}
	raw, _ := json.Marshal(draft)
	_, command := m.Update(Result{Epoch: m.Epoch, Kind: "resume", Value: api.Response{OK: true, Data: raw}})
	if command == nil || !m.Busy || m.ActiveWrite || m.BackMode != "list" || m.Form != nil || m.Plan != nil {
		t.Fatal("completed recovery stayed locked or retained a stale editor/plan")
	}
	data := Snapshot{
		Book:    api.BookContext{Setup: &api.BookSetup{Name: "Recovery Co", Currency: "USD", FiscalYear: 2026}},
		Drafts:  api.DraftPage{Drafts: []api.SavedDraft{draft}},
		Reports: api.CoreReports{AsOf: "2026-01-31"},
	}
	m.Update(Result{Epoch: m.Epoch, Kind: "reload", Value: data})
	m.Update(keyMsg("esc"))
	if m.Mode != "list" {
		t.Fatal("recovery result cannot return to refreshed book")
	}
	m.Area = areaTransactions
	m.openSelected()
	if m.Mode != "form" || m.Form.Version != 2 || m.Plan != nil {
		t.Fatal("editing resumed an obsolete snapshot or review")
	}
}

func TestSavedSourceFactsRemainExactThroughAccountingEdits(t *testing.T) {
	m := testModel(t)
	empty := ""
	source := &api.SourceEvent{ID: "receipt-001", Description: "Original facts\nwith another line", EvidenceReference: &empty}
	data := api.JournalDraftData{Date: "2026-01-15", Source: source, Lines: []api.JournalLine{{}, {}}}
	m.Form = journalForm(data, "saved-draft", 1)
	m.Mode = "form"
	m.Form.focus(4)
	m.Update(tea.PasteMsg{Content: "Changed facts"})
	if m.Form.draftData().Source != source || !m.Form.unchanged() {
		t.Fatal("saved source descriptor changed during editing")
	}
	m.Form.focus(journalHeaderFields + 1)
	m.Update(tea.PasteMsg{Content: "25.00"})
	if m.Form.draftData().Lines[0].Debit != "25.00" || m.Form.draftData().Source != source {
		t.Fatal("accounting edit changed original source facts")
	}
}

func TestAuthFailureCodesEnterUnauthenticatedWithHumanReason(t *testing.T) {
	cases := []struct {
		name       string
		status     int
		code       string
		retryable  bool
		wantAuth   bool
		wantSubstr string
	}{
		{"http 401", 401, "authentication_required", false, true, "Sign in to open your books"},
		{"token revoked (status 0)", 0, "token_revoked", false, true, "revoked"},
		{"token expired (status 0)", 0, "token_expired", false, true, "expired"},
		{"token invalid (status 0)", 0, "token_invalid", false, true, "no longer valid"},
		{"wrong service credential (status 0)", 0, "credential_not_for_this_service", false, true, "not valid for this service"},
		{"non-retryable exchange failed", 0, "exchange_failed", false, true, "not accepted"},
		{"retryable exchange failed stays error", 0, "exchange_failed", true, false, ""},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			m := testModel(t)
			err := &api.Error{
				Status: tc.status,
				Response: api.Response{
					OK: false,
					Error: &api.Failure{
						Code:      tc.code,
						Message:   "refused",
						Retryable: tc.retryable,
					},
				},
			}
			m.Update(Result{Epoch: m.Epoch, Kind: "reload", Err: err})
			if tc.wantAuth {
				if m.Mode != "unauthenticated" {
					t.Fatalf("expected unauthenticated mode for %s, got %q", tc.code, m.Mode)
				}
				view := m.View().Content
				if !strings.Contains(view, "Connect to Rastrata") || !strings.Contains(view, tc.wantSubstr) {
					t.Fatalf("expected human reason %q on Connect screen:\n%s", tc.wantSubstr, view)
				}
			} else {
				if m.Mode == "unauthenticated" {
					t.Fatalf("retryable %s should not falsely enter unauthenticated mode", tc.code)
				}
				if m.LoadError == "" {
					t.Fatal("expected LoadError on non-auth reload failure")
				}
			}
		})
	}
}

func mockHostedServer(t *testing.T, handler func(op string, req api.Request, r *http.Request) (int, any)) *httptest.Server {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if r.URL.Path == "/auth/agent-token" {
			status, payload := handler("auth.exchange", api.Request{}, r)
			w.WriteHeader(status)
			_ = json.NewEncoder(w).Encode(payload)
			return
		}
		op := strings.TrimPrefix(r.URL.Path, "/v1/")
		var req api.Request
		_ = json.NewDecoder(r.Body).Decode(&req)
		status, payload := handler(op, req, r)
		w.WriteHeader(status)
		if resp, ok := payload.(api.Response); ok {
			_ = json.NewEncoder(w).Encode(resp)
			return
		}
		raw, _ := json.Marshal(payload)
		env := api.Response{
			Version:     api.Version,
			BookID:      req.BookID,
			OK:          status == http.StatusOK,
			OperationID: req.OperationID,
			Data:        raw,
		}
		_ = json.NewEncoder(w).Encode(env)
	}))
	t.Cleanup(srv.Close)
	return srv
}

func validMockReadPayloads(bookName string) map[string]any {
	basis := "accrual"
	hash := strings.Repeat("a", 64)
	head := api.LedgerHead{Sequence: "1", ChainHash: hash, BookRevision: "1"}
	setup := &api.BookSetup{
		Name:        bookName,
		Currency:    "USD",
		FiscalYear:  2026,
		PeriodModel: "monthly",
		Basis:       &basis,
		Accounts: []api.InitialAccount{
			{Code: "1000", Name: "Checking", Role: "asset"},
			{Code: "3000", Name: "Owner capital", Role: "equity"},
		},
	}
	return map[string]any{
		"book.get": api.BookContext{
			Enabled:     true,
			BookID:      "local-book",
			Setup:       setup,
			Mode:        "hosted",
			Permissions: []string{"read", "draft", "post", "configure", "correct", "close"},
			Head:        &head,
		},
		"accounts.list": api.AccountList{
			Currency:              "USD",
			ConfigurationRevision: "1",
			SuggestedEffectiveOn:  "2026-01-01",
			Accounts: []api.AccountRow{
				{ID: "1000", Code: "1000", Name: "Checking", Role: "asset", OpenedOn: "2026-01-01", Balance: "20675.00"},
			},
		},
		"drafts.list": api.DraftPage{Count: 0, Page: 1, PageSize: 25, Drafts: []api.SavedDraft{}},
		"journal.list": api.JournalPage{
			Head: head,
			Scope: api.RegisterScope{
				Revision: "1", AsOf: "2026-12-04", PopulationHash: hash, Basis: "accrual", Currency: "USD", CompilerVersion: "1",
			},
			Context:     api.RegisterContext{BookName: bookName, Currency: "USD", Description: "Register", SavedMessage: "Saved"},
			Accounts:    []api.AccountChoice{},
			Entries:     []api.RegisterEntry{},
			Count:       0,
			Page:        1,
			PageSize:    25,
			Drafts:      []api.DraftSummary{},
			Corrections: []api.Correction{},
		},
		"reports.get": api.CoreReports{
			CompilerVersion: "1",
			PopulationHash:  hash,
			BookRevision:    "1",
			PostingSequence: "1",
			AsOf:            "2026-12-04",
			PeriodStart:     "2026-01-01",
			Currency:        "USD",
			Basis:           "accrual",
			FiscalYear:      api.FiscalYear{Year: 2026, StartsOn: "2026-01-01", EndsOn: "2026-12-31"},
			TrialBalance:    api.TrialBalance{Rows: []api.ReportRow{}, Debit: "0.00", Credit: "0.00", Balanced: true, FiscalYearStart: "2026-01-01"},
			ProfitAndLoss: api.ProfitLoss{
				Rows:      []api.StatementRow{},
				Revenue:   "20900.00",
				Expenses:  "225.00",
				NetIncome: "20675.00",
				Totals:    []api.StatementTotal{},
			},
			BalanceSheet: api.BalanceSheet{
				Rows: []api.StatementRow{}, Assets: "20675.00", Liabilities: "0.00", Equity: "20675.00",
				CurrentEarnings: "20675.00", Balanced: true, ContributedEquity: "0.00", PriorEarnings: "0.00", Difference: "0.00",
				Totals: []api.StatementTotal{},
			},
			Warnings: []api.ReportWarning{},
		},
		"periods.list": api.PeriodList{
			BookRevision: "1",
			Calendar: api.CalendarSummary{
				Today: "2026-12-04", FirstDate: "2026-01-01", LastDate: "2026-12-31",
				FiscalYearStartMonth: 1, PeriodModel: "monthly", FiscalYears: []api.FiscalYearRow{},
			},
			Periods: []api.PeriodRow{},
			History: []api.PeriodHistory{},
		},
	}
}

func TestUnauthenticatedRetryReloadsClientAndConnects(t *testing.T) {
	revokedKey := "rsa_0123456789abcdef_" + strings.Repeat("A", 43)
	validKey := "rsa_fedcba9876543210_" + strings.Repeat("B", 43)
	payloads := validMockReadPayloads("Northstar Bakery")

	srv := mockHostedServer(t, func(op string, req api.Request, r *http.Request) (int, any) {
		if op == "auth.exchange" {
			var body struct {
				Key string `json:"key"`
			}
			_ = json.NewDecoder(r.Body).Decode(&body)
			if body.Key == validKey {
				return http.StatusOK, map[string]any{"token": "jwt-ok", "expiresIn": 300}
			}
			return http.StatusUnauthorized, map[string]any{"code": "key_revoked", "message": "Key was revoked"}
		}
		if r.Header.Get("Authorization") != "Bearer jwt-ok" {
			return http.StatusUnauthorized, api.Response{
				Version: api.Version, BookID: req.BookID, OK: false,
				Error: &api.Failure{Code: "authentication_required", Message: "Sign in required"},
			}
		}
		if p, ok := payloads[op]; ok {
			return http.StatusOK, p
		}
		return http.StatusNotFound, api.Response{
			Version: api.Version, BookID: req.BookID, OK: false,
			Error: &api.Failure{Code: "not_found", Message: "not found"},
		}
	})

	badClient, err := api.New(srv.URL, "local-book", t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	badClient.Credential = revokedKey

	goodClient, err := api.New(srv.URL, "local-book", t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	goodClient.Credential = validKey

	var signedIn atomic.Bool
	var reloadCalls atomic.Int32
	m := NewModelWithOptions(context.Background(), badClient, Options{
		BusinessName: "Northstar Bakery",
		ReloadClient: func() (*api.Client, error) {
			reloadCalls.Add(1)
			if signedIn.Load() {
				return goodClient, nil
			}
			return badClient, nil
		},
	})
	m.NoColor = true
	m.syncTheme()

	// Initial load hits revoked rsa_ key -> enters unauthenticated with clear reason!
	settle(t, m, m.Init())
	if m.Mode != "unauthenticated" {
		t.Fatalf("expected unauthenticated mode on revoked key, got %q (loadErr=%q notice=%q)", m.Mode, m.LoadError, m.Notice)
	}
	if !strings.Contains(m.View().Content, "revoked") {
		t.Fatalf("unauthenticated screen missing revoked reason:\n%s", m.View().Content)
	}

	// Simulate user completing `rastrata login` in another terminal, then pressing `r`.
	signedIn.Store(true)
	_, cmd := m.Update(keyMsg("r"))
	settle(t, m, cmd)

	if reloadCalls.Load() != 1 {
		t.Fatalf("expected ReloadClient to be called once on r retry, got %d", reloadCalls.Load())
	}
	if m.Mode != "list" || !m.Loaded || m.Area != areaHome {
		t.Fatalf("expected connected Home after r retry, got mode=%q loaded=%v area=%d", m.Mode, m.Loaded, m.Area)
	}
	if m.Client != goodClient {
		t.Fatal("model did not swap to the refreshed api.Client")
	}
	home := m.View().Content
	if !strings.Contains(home, "Northstar Bakery") || !strings.Contains(home, "$20,675.00") {
		t.Fatalf("Home did not load real book figures after reconnect:\n%s", home)
	}
}

func TestLoadingAndNetworkErrorNeverFlashNoBookConfigured(t *testing.T) {
	m := testModel(t)
	// Trigger Init() without settling — model is in initial loading state (!Loaded && Busy).
	_ = m.Init()
	loadingView := m.View().Content
	if !strings.Contains(loadingView, "Loading your books...") {
		t.Fatalf("initial loading view missing calm loading state:\n%s", loadingView)
	}
	for _, forbidden := range []string{"No book configured", "Press r to set up your book"} {
		if strings.Contains(loadingView, forbidden) {
			t.Fatalf("loading view flashed forbidden text %q:\n%s", forbidden, loadingView)
		}
	}

	// Initial reload fails with connection_failed -> clean connection error screen, NEVER "No book configured"!
	connErr := m.Client.Failure("connection_failed", "dial tcp refused", "", true)
	m.Update(Result{Epoch: m.Epoch, Kind: "reload", Err: connErr})
	errView := m.View().Content
	if !strings.Contains(errView, "Could not connect to Rastrata") || !strings.Contains(errView, "r retry") {
		t.Fatalf("connection error view missing expected guidance:\n%s", errView)
	}
	for _, forbidden := range []string{"No book configured", "Press r to set up your book"} {
		if strings.Contains(errView, forbidden) {
			t.Fatalf("connection error view flashed forbidden text %q:\n%s", forbidden, errView)
		}
	}

	// Pressing e opens full error details from the connection error screen.
	m.Update(keyMsg("e"))
	if m.Mode != "detail" || !strings.Contains(m.Detail.GetContent(), "dial tcp refused") {
		t.Fatalf("e did not open error details from connection error state: mode=%q", m.Mode)
	}

	// Only after BookGet succeeds with Setup == nil (Loaded == true) does setup appear.
	m.Mode = "list"
	m.Update(Result{Epoch: m.Epoch, Kind: "reload", Value: Snapshot{
		Book: api.BookContext{Enabled: true, BookID: "local-book", Mode: "local", Setup: nil},
	}})
	if !m.Loaded || m.Mode != "form" || m.Form == nil || m.Form.Kind != "setup" {
		t.Fatalf("expected setup form when BookGet succeeded with Setup == nil, got loaded=%v mode=%q", m.Loaded, m.Mode)
	}
	// Esc out of clean setup form shows "Set up your book" (not "No book configured").
	m.Update(keyMsg("esc"))
	unconfView := m.View().Content
	if !strings.Contains(unconfView, "Set up your book") || strings.Contains(unconfView, "No book configured") {
		t.Fatalf("unexpected unconfigured view:\n%s", unconfView)
	}
}

func TestHostedUnconfiguredBookSetupUsesBookConfigureAndRespectsPermissions(t *testing.T) {
	t.Run("hosted with configure calls book.configure", func(t *testing.T) {
		var mu sync.Mutex
		var called []string
		var configured bool
		payloads := validMockReadPayloads("Hosted Studio")

		srv := mockHostedServer(t, func(op string, req api.Request, r *http.Request) (int, any) {
			mu.Lock()
			called = append(called, op)
			isConfigured := configured
			mu.Unlock()
			switch op {
			case "book.get":
				if !isConfigured {
					return http.StatusOK, api.BookContext{
						Enabled: true, BookID: "local-book", Mode: "hosted", Setup: nil,
						Permissions: []string{"read", "draft", "post", "configure"},
					}
				}
				return http.StatusOK, payloads["book.get"]
			case "book.configure":
				var input api.BookSetup
				_ = json.Unmarshal(req.Input, &input)
				mu.Lock()
				configured = true
				mu.Unlock()
				return http.StatusOK, api.SetupResult{Setup: input, OutcomeSequence: "1"}
			case "book.setup":
				return http.StatusForbidden, api.Response{
					Version: api.Version, BookID: req.BookID, OK: false,
					Error: &api.Failure{Code: "permission_denied", Message: "book.setup requires provision"},
				}
			default:
				if p, ok := payloads[op]; ok {
					return http.StatusOK, p
				}
				return http.StatusNotFound, api.Response{
					Version: api.Version, BookID: req.BookID, OK: false,
					Error: &api.Failure{Code: "not_found", Message: "not found"},
				}
			}
		})

		client, err := api.New(srv.URL, "local-book", t.TempDir())
		if err != nil {
			t.Fatal(err)
		}
		m := NewModelWithOptions(context.Background(), client, Options{BusinessName: "Hosted Studio"})
		m.NoColor = true
		m.Now = func() time.Time { return time.Date(2028, time.March, 15, 0, 0, 0, 0, time.UTC) }
		m.syncTheme()

		settle(t, m, m.Init())
		if m.Mode != "form" || m.Form == nil || m.Form.Kind != "setup" {
			t.Fatalf("expected setup form for hosted book with configure permission, got mode=%q", m.Mode)
		}
		if m.Form.value(0) != "Hosted Studio" {
			t.Fatalf("expected Book name prefilled with BusinessName, got %q", m.Form.value(0))
		}
		if m.Form.value(3) != "2028-01-01" {
			t.Fatalf("expected Books start from m.now().Year()=2028-01-01, got %q", m.Form.value(3))
		}
		settle(t, m, m.submitForm())

		mu.Lock()
		ops := append([]string(nil), called...)
		mu.Unlock()
		seenConfigure := false
		for _, op := range ops {
			if op == "book.setup" {
				t.Fatalf("hosted setup MUST NOT call book.setup, called=%v", ops)
			}
			if op == "book.configure" {
				seenConfigure = true
			}
		}
		if !seenConfigure {
			t.Fatalf("expected book.configure to be called, called=%v", ops)
		}
		if m.Mode != "list" || m.Data.Book.Setup == nil {
			t.Fatalf("book did not finish configuring: mode=%q setup=%v", m.Mode, m.Data.Book.Setup)
		}
	})

	t.Run("hosted without configure shows plain-English message without setupForm", func(t *testing.T) {
		m := testModel(t)
		m.Update(Result{Epoch: m.Epoch, Kind: "reload", Value: Snapshot{
			Book: api.BookContext{
				Enabled:     true,
				BookID:      "local-book",
				Mode:        "hosted",
				Setup:       nil,
				Permissions: []string{"read", "draft"},
			},
		}})
		if m.Mode != "list" || m.Form != nil {
			t.Fatalf("read/draft-only hosted agent must NOT force open setupForm: mode=%q form=%v", m.Mode, m.Form)
		}
		view := m.View().Content
		want := "This business has not finished setup yet. Complete setup in Rastrata, then press r to refresh."
		if !strings.Contains(view, want) {
			t.Fatalf("expected plain-English unconfigured message %q, got:\n%s", want, view)
		}
	})
}

func TestTableColumnSizingZeroClippedFiguresAtAllSizes(t *testing.T) {
	m := testModel(t)
	basis := "accrual"
	m.Loaded = true
	m.Data.Book.Setup = &api.BookSetup{Name: "Precision Ledger LLC", Currency: "USD", FiscalYear: 2026, Basis: &basis}
	longName := "Primary Business Operating Checking Account with Very Long Bank Description Name"
	m.Data.Accounts = api.AccountList{
		Currency: "USD",
		Accounts: []api.AccountRow{
			{ID: "1000", Code: "1000", Name: longName, Role: "asset", Balance: "20675.00"},
			{ID: "1010", Code: "1010", Name: "Petty Cash Reserve Account With Zero Activity", Role: "asset", Balance: "0.00"},
			{ID: "1020", Code: "1020", Name: "Secondary Treasury Reserve Account", Role: "asset", Balance: "0.00"},
			{ID: "4000", Code: "4000", Name: "Consulting & Professional Advisory Services Revenue", Role: "income", Balance: "20900.00"},
			{ID: "5000", Code: "5000", Name: "Cloud Hosting and Infrastructure Subscriptions", Role: "expense", Balance: "180.00"},
			{ID: "5100", Code: "5100", Name: "Office Supplies and Stationery Expenses", Role: "expense", Balance: "45.00"},
		},
	}
	desc := "Monthly advisory invoice settlement with a very long memo description"
	m.Data.Journal = api.JournalPage{
		Count: 2, Page: 1, PageSize: 25,
		Entries: []api.RegisterEntry{
			{ID: "j1", Date: "2026-01-10", Reference: "INV-2026-0001", Description: &desc, Amount: "20900.00"},
			{ID: "j2", Date: "2026-01-12", Reference: "EXP-2026-0002", Description: &desc, Amount: "180.00"},
		},
	}
	m.Data.Inbox = api.InboxPage{
		Count: 2, Page: 1, PageSize: 25,
		Counts: api.InboxCounts{ToReview: 2},
		Items: []api.InboxItem{
			{ID: "i1", Status: "new", Line: api.InboxLine{Date: "2026-01-14", Description: longName, Amount: "20900.00", Currency: "USD"}},
			{ID: "i2", Status: "new", Line: api.InboxLine{Date: "2026-01-15", Description: "Cloud Hosting Provider Inc.", Amount: "-45.00", Currency: "USD"}},
		},
	}
	m.Data.Reports = api.CoreReports{
		AsOf:        "2026-12-04",
		PeriodStart: "2026-01-01",
		Currency:    "USD",
		Basis:       "accrual",
		ProfitAndLoss: api.ProfitLoss{
			Rows: []api.StatementRow{
				{AccountID: "4000", Code: "4000", Name: "Consulting & Professional Advisory Services Revenue", Role: "income", Amount: "20900.00"},
				{AccountID: "5000", Code: "5000", Name: "Cloud Hosting and Infrastructure Subscriptions", Role: "expense", Amount: "180.00"},
				{AccountID: "5100", Code: "5100", Name: "Office Supplies and Stationery Expenses", Role: "expense", Amount: "45.00"},
				{AccountID: "5200", Code: "5200", Name: "Travel and Meals Zero Balance Line", Role: "expense", Amount: "0.00"},
				{AccountID: "5300", Code: "5300", Name: "Legal Fees Zero Balance Line", Role: "expense", Amount: "0.00"},
			},
			Revenue:   "20900.00",
			Expenses:  "225.00",
			NetIncome: "20675.00",
		},
		BalanceSheet: api.BalanceSheet{
			Rows: []api.StatementRow{
				{AccountID: "1000", Code: "1000", Name: longName, Role: "asset", Amount: "20675.00"},
				{AccountID: "1010", Code: "1010", Name: "Zero Balance Checking", Role: "asset", Amount: "0.00"},
				{AccountID: "1020", Code: "1020", Name: "Zero Balance Savings", Role: "asset", Amount: "0.00"},
			},
			Assets:          "20675.00",
			Liabilities:     "0.00",
			CurrentEarnings: "20675.00",
			Equity:          "20675.00",
			Balanced:        true,
		},
		TrialBalance: api.TrialBalance{
			Rows: []api.ReportRow{
				{AccountID: "1000", Code: "1000", Name: longName, Debit: "20675.00", Credit: "0.00"},
				{AccountID: "4000", Code: "4000", Name: "Consulting & Professional Advisory Services Revenue", Debit: "0.00", Credit: "20900.00"},
				{AccountID: "5000", Code: "5000", Name: "Cloud Hosting and Infrastructure Subscriptions", Debit: "180.00", Credit: "0.00"},
				{AccountID: "5100", Code: "5100", Name: "Office Supplies and Stationery Expenses", Debit: "45.00", Credit: "0.00"},
			},
			Debit:    "20900.00",
			Credit:   "20900.00",
			Balanced: true,
		},
	}

	sizes := [][2]int{{80, 24}, {110, 32}, {40, 20}}
	for _, sz := range sizes {
		m.Update(tea.WindowSizeMsg{Width: sz[0], Height: sz[1]})

		// Reports -> Profit & Loss must render all 4 exact figures unclipped!
		m.Area = areaReports
		m.Statement = stmtProfitAndLoss
		m.ReportScroll = 0
		plTop := m.View().Content
		// Scroll to bottom to ensure totals are also reachable & unclipped even at 40x20.
		m.Update(keyMsg("end"))
		plBot := m.View().Content
		plAll := plTop + "\n" + plBot
		for _, fig := range []string{"$20,900.00", "$180.00", "$45.00", "$20,675.00"} {
			if !strings.Contains(plAll, fig) {
				t.Fatalf("P&L at %dx%d clipped figure %s:\nTOP:\n%s\nBOT:\n%s", sz[0], sz[1], fig, plTop, plBot)
			}
		}
		// At 80x24 and 110x32, every P&L figure and double rule fits in a single frame!
		if sz[0] >= 80 {
			for _, fig := range []string{"$20,900.00", "$180.00", "$45.00", "$20,675.00", "═"} {
				if !strings.Contains(plTop, fig) {
					t.Fatalf("P&L at %dx%d missing %s in first frame:\n%s", sz[0], sz[1], fig, plTop)
				}
			}
		}

		// Home KPIs & accounts
		m.Area = areaHome
		m.HomeScroll = 0
		homeTop := m.View().Content
		for _, fig := range []string{"$20,900.00", "$20,675.00"} {
			if !strings.Contains(homeTop, fig) {
				t.Fatalf("Home at %dx%d clipped figure %s:\n%s", sz[0], sz[1], fig, homeTop)
			}
		}

		// Accounts chart
		m.Area = areaAccounts
		m.Data.Activity = nil
		accts := m.View().Content
		for _, fig := range []string{"$20,675.00", "$20,900.00"} {
			if sz[1] >= 24 && !strings.Contains(accts, fig) {
				t.Fatalf("Accounts at %dx%d clipped figure %s:\n%s", sz[0], sz[1], fig, accts)
			}
		}

		// Transactions Posted
		m.Area = areaTransactions
		m.TxView = txPosted
		posted := m.View().Content
		for _, fig := range []string{"$20,900.00", "$180.00"} {
			if !strings.Contains(posted, fig) {
				t.Fatalf("Posted transactions at %dx%d clipped figure %s:\n%s", sz[0], sz[1], fig, posted)
			}
		}

		// Reports -> Trial Balance
		m.Area = areaReports
		m.Statement = stmtTrialBalance
		m.ReportScroll = 0
		tbTop := m.View().Content
		m.Update(keyMsg("end"))
		tbAll := tbTop + "\n" + m.View().Content
		for _, fig := range []string{"$20,900.00", "$180.00", "$45.00", "$20,675.00"} {
			if !strings.Contains(tbAll, fig) {
				t.Fatalf("Trial Balance at %dx%d clipped figure %s:\n%s", sz[0], sz[1], fig, tbAll)
			}
		}
	}
}

func TestFormScrollDetailHeightAndHomeReportsScroll(t *testing.T) {
	m := testModel(t)
	m.Loaded = true
	m.Data.Book.Setup = &api.BookSetup{Name: "Scroll Co", Currency: "USD", FiscalYear: 2026}
	m.Update(tea.WindowSizeMsg{Width: 80, Height: 24})

	// Detail height matches exact chrome height (24 - 7 = 17).
	if m.Detail.Height() != 17 {
		t.Fatalf("expected Detail height 17 at 80x24, got %d", m.Detail.Height())
	}

	// Journal form has 12 fields (header=6 + 2 lines*3); focus last field and ensure input & cursor NEVER clip!
	m.newJournal(nil)
	lastIdx := len(m.Form.Fields) - 1
	m.Form.Fields[lastIdx].Input.SetValue("9876.54")
	m.Form.focus(lastIdx)
	v := m.View()
	if v.Cursor == nil {
		t.Fatal("focused last form input had nil cursor (clipped off bottom)")
	}
	// Footer starts at row 21 (24 - 3); cursor must be strictly above footer!
	if v.Cursor.Y < 3 || v.Cursor.Y >= 21 {
		t.Fatalf("focused input cursor Y=%d is outside visible body [3, 21)", v.Cursor.Y)
	}
	if !strings.Contains(v.Content, "9876.54") {
		t.Fatalf("focused input value 9876.54 clipped off form viewport:\n%s", v.Content)
	}

	// Reports scrolling at 80x24 with 20 P&L rows: initially shows ↓ more, End scrolls down to NET INCOME & ═!
	m.Mode = "list"
	m.Form = nil
	m.Area = areaReports
	m.Statement = stmtProfitAndLoss
	rows := make([]api.StatementRow, 20)
	for i := range rows {
		rows[i] = api.StatementRow{
			AccountID: fmt.Sprintf("5%03d", i),
			Code:      fmt.Sprintf("5%03d", i),
			Name:      fmt.Sprintf("Expense category %02d", i+1),
			Role:      "expense",
			Amount:    "10.00",
		}
	}
	m.Data.Reports = api.CoreReports{
		AsOf: "2026-12-04", PeriodStart: "2026-01-01", Currency: "USD",
		ProfitAndLoss: api.ProfitLoss{Rows: rows, Revenue: "1000.00", Expenses: "200.00", NetIncome: "800.00"},
	}
	m.ReportScroll = 0
	topReport := m.View().Content
	if !strings.Contains(topReport, "↓ more") {
		t.Fatalf("tall report at 80x24 missing ↓ more overflow indicator:\n%s", topReport)
	}
	m.Update(keyMsg("end"))
	botReport := m.View().Content
	if !strings.Contains(botReport, "NET INCOME") || !strings.Contains(botReport, "$800.00") || !strings.Contains(botReport, "═") {
		t.Fatalf("End key did not scroll report totals & double rule into view:\n%s", botReport)
	}
	if strings.Contains(botReport, "↓ more") {
		t.Fatalf("↓ more should disappear at bottom of report:\n%s", botReport)
	}

	// Home scrolling at 80x24 with attention banner + 8 accounts.
	m.Area = areaHome
	m.HomeScroll = 0
	m.Data.Inbox.Counts.ToReview = 2
	accts := make([]api.AccountRow, 8)
	for i := range accts {
		accts[i] = api.AccountRow{
			ID: fmt.Sprintf("10%02d", i), Code: fmt.Sprintf("10%02d", i),
			Name: fmt.Sprintf("Bank Account %d", i+1), Role: "asset", Balance: "100.00",
		}
	}
	m.Data.Accounts.Accounts = accts
	homeTop := m.View().Content
	if !strings.Contains(homeTop, "↓ more") {
		t.Fatalf("tall Home at 80x24 missing ↓ more indicator:\n%s", homeTop)
	}
	m.Update(keyMsg("end"))
	homeBot := m.View().Content
	if !strings.Contains(homeBot, "Bank Account 8") {
		t.Fatalf("Home End key did not scroll last account into view:\n%s", homeBot)
	}
}

func TestLeavingUnsavedFormFiresZeroRPCs(t *testing.T) {
	m := testModel(t)
	m.Loaded = true
	m.Data.Book.Setup = &api.BookSetup{Name: "Fast Co", Currency: "USD", FiscalYear: 2026}
	m.newJournal(nil)
	m.Update(tea.PasteMsg{Content: "2026-01-20"})
	if !m.Form.Dirty {
		t.Fatal("form should be dirty after edit")
	}
	m.Update(keyMsg("esc"))
	if m.Mode != "leave" {
		t.Fatalf("expected leave confirmation, got %q", m.Mode)
	}
	_, cmd := m.Update(keyMsg("y"))
	if cmd != nil || m.Busy {
		t.Fatalf("leaving unsaved form must NOT trigger network RPCs: cmd=%v busy=%v", cmd != nil, m.Busy)
	}
	if m.Mode != "list" || m.Form != nil {
		t.Fatalf("expected immediate return to list with nil Form, got mode=%q form=%v", m.Mode, m.Form)
	}
}

func TestQuitReliabilityAndRefreshConsistency(t *testing.T) {
	isQuit := func(cmd tea.Cmd) bool {
		if cmd == nil {
			return false
		}
		_, ok := cmd().(tea.QuitMsg)
		return ok
	}

	m := testModel(t)
	m.Loaded = true
	m.Data.Book.Setup = &api.BookSetup{Name: "Quit Co", Currency: "USD", FiscalYear: 2026}

	// Open Help with ? -> quit directly with q.
	m.Update(keyMsg("?"))
	if m.Mode != "help" {
		t.Fatalf("expected help mode, got %q", m.Mode)
	}
	if _, cmd := m.Update(keyMsg("q")); !isQuit(cmd) {
		t.Fatal("q did not quit directly from help mode")
	}

	// Press ? again inside Help toggles it closed cleanly; then q quits!
	m.Update(keyMsg("?"))
	if m.Mode != "list" {
		t.Fatalf("second ? did not close help cleanly, got %q", m.Mode)
	}
	if _, cmd := m.Update(keyMsg("q")); !isQuit(cmd) {
		t.Fatal("q did not quit after closing help")
	}

	// Open Help -> Esc -> q quits cleanly!
	m.Update(keyMsg("?"))
	m.Update(keyMsg("esc"))
	if m.Mode != "list" {
		t.Fatalf("Esc did not return from help to list, got %q", m.Mode)
	}
	if _, cmd := m.Update(keyMsg("q")); !isQuit(cmd) {
		t.Fatal("q did not quit after Esc from help")
	}

	// Back-to-back Esc+q delivered as alt+q in PTY also quits cleanly from help!
	m.Update(keyMsg("?"))
	altQ := tea.KeyPressMsg(tea.Key{Code: 'q', Mod: tea.ModAlt})
	if _, cmd := m.Update(altQ); !isQuit(cmd) {
		t.Fatal("alt+q (fast Esc+q in PTY) did not quit cleanly from help")
	}

	// r on Home triggers refresh (standardized across all 4 places).
	m.Mode = "list"
	m.Area = areaHome
	m.Data.Inbox.Counts.ToReview = 3
	_, cmd := m.Update(keyMsg("r"))
	if cmd == nil || !m.Busy || m.Area != areaHome {
		t.Fatalf("r on Home should trigger refresh, not jump areas: busy=%v area=%d", m.Busy, m.Area)
	}
	// q while busy on a read (!ActiveWrite) quits cleanly!
	if _, qCmd := m.Update(keyMsg("q")); !isQuit(qCmd) {
		t.Fatal("q did not quit cleanly while waiting on a read")
	}
}

func TestThemeEnvDetectionAndTermDumb(t *testing.T) {
	client, err := api.New("http://127.0.0.1:4010", "local-book", t.TempDir())
	if err != nil {
		t.Fatal(err)
	}

	t.Run("COLORFGBG light background starts light", func(t *testing.T) {
		t.Setenv("RASTRATA_THEME", "")
		t.Setenv("COLORFGBG", "0;15")
		t.Setenv("NO_COLOR", "")
		t.Setenv("TERM", "xterm-256color")
		m := NewModel(context.Background(), client)
		if m.IsDark || m.Theme.IsDark {
			t.Fatal("expected IsDark=false for COLORFGBG=0;15")
		}
		if m.NoColor {
			t.Fatal("expected NoColor=false for xterm-256color")
		}
	})

	t.Run("RASTRATA_THEME overrides COLORFGBG", func(t *testing.T) {
		t.Setenv("COLORFGBG", "15;0")
		t.Setenv("RASTRATA_THEME", "light")
		t.Setenv("NO_COLOR", "")
		t.Setenv("TERM", "xterm-256color")
		m := NewModel(context.Background(), client)
		if m.IsDark {
			t.Fatal("expected RASTRATA_THEME=light to force IsDark=false")
		}
	})

	t.Run("TERM=dumb enables NoColor", func(t *testing.T) {
		t.Setenv("NO_COLOR", "")
		t.Setenv("TERM", "dumb")
		m := NewModel(context.Background(), client)
		if !m.NoColor {
			t.Fatal("expected TERM=dumb to enable NoColor")
		}
		m.Data.Book.Setup = &api.BookSetup{Name: "Dumb Term Co", Currency: "USD", FiscalYear: 2026}
		if strings.Contains(m.View().Content, "\x1b") {
			t.Fatal("TERM=dumb leaked ANSI escape sequences")
		}
	})
}

func TestNoJargonOrRawJSONAndPureView(t *testing.T) {
	m := testModel(t)
	m.Loaded = true
	m.BusinessName = "Northstar Bakery"
	m.Data.Book = api.BookContext{
		Enabled: true,
		BookID:  "local-book",
		Mode:    "hosted",
		Setup:   &api.BookSetup{Name: "Northstar Bakery", Currency: "USD", FiscalYear: 2026},
	}

	// 1. planContent uses "Review before posting", not "Draft -> Review -> Durable receipt".
	planOut := m.planContent(api.PreparedOperation{PlanID: "p1", Kind: "postDraft", Valid: true})
	if !strings.Contains(planOut, "Review before posting") || strings.Contains(planOut, "Draft -> Review -> Durable receipt") {
		t.Fatalf("planContent still has legacy jargon:\n%s", planOut)
	}

	// 2. Hosted i Inspect omits "Book ID: local-book" and shows connected business name instead.
	inspectOut := m.inspectContent()
	if strings.Contains(inspectOut, "local-book") || strings.Contains(inspectOut, "Book ID") {
		t.Fatalf("hosted Inspect leaked Book ID / local-book:\n%s", inspectOut)
	}
	if !strings.Contains(inspectOut, "Business:") || !strings.Contains(inspectOut, "Northstar Bakery") {
		t.Fatalf("hosted Inspect missing connected business name:\n%s", inspectOut)
	}

	// 3. Source, status, draft, and resumed result detail views render clean key-value text (NO raw JSON braces!).
	srcOut := m.sourceContent(api.SourceRecord{
		Source: api.SourceEvent{ID: "src-1", Description: "Bank deposit"},
		Status: "posted",
		Drafts: api.SourceDraftPage{Count: 1, Page: 1},
	})
	stOut := m.operationStatusContent(api.OperationStatus{OperationID: "op-1", Kind: "postDraft", Disposition: "committed"})
	drOut := m.draftContent(api.SavedDraft{
		ID: "dr-1", Version: 2, Status: "rejected",
		Data: api.JournalDraftData{Date: "2026-01-15", Reference: "REF-1", Narration: "Supplies"},
	}, "Press r to recover.")
	resOut := m.resumedResultContent(json.RawMessage(`{"status":"ok","count":2}`))
	for _, out := range []string{srcOut, stOut, drOut, resOut} {
		if strings.Contains(out, "{") || strings.Contains(out, "}") {
			t.Fatalf("detail view leaked raw JSON braces:\n%s", out)
		}
	}

	// 4. 'o' on Home/Transactions/Accounts/Reports does NOT open Operation ID form.
	m.Mode = "list"
	for area := 0; area < areaCount; area++ {
		m.Area = area
		m.Update(keyMsg("o"))
		if m.Form != nil {
			t.Fatalf("o opened Operation ID form on area %d outside recovery mode", area)
		}
	}

	// 5. View() is 100% pure: concurrent View() calls pass cleanly under -race with zero mutations!
	m.NoColor = false // intentionally out of sync with m.Theme.NoColor=true to verify View() does not mutate m!
	var wg sync.WaitGroup
	for i := 0; i < 4; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for j := 0; j < 20; j++ {
				v := m.View()
				if v.MouseMode != tea.MouseModeNone {
					t.Error("expected MouseModeNone")
				}
			}
		}()
	}
	wg.Wait()
	if !m.Theme.NoColor {
		t.Fatal("View() mutated m.Theme instead of staying pure")
	}
}
