package tui

import (
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"unicode"

	tea "charm.land/bubbletea/v2"
	"charm.land/lipgloss/v2"
	"charm.land/lipgloss/v2/table"
	"github.com/Gant-Street/rastrata/apps/terminal/internal/api"
	"github.com/charmbracelet/x/ansi"
)

// Ledger text is untrusted data, never terminal escape sequences. Control
// characters are stripped before rendering labels, titles, and diagnostics.
func safe(value string) string {
	return strings.Map(func(r rune) rune {
		if unicode.IsControl(r) {
			return ' '
		}
		return r
	}, value)
}

func clip(value string, width int) string {
	return ansi.Truncate(safe(value), max(1, width), "…")
}

func pad(value string, width int) string {
	value = clip(value, width)
	return value + strings.Repeat(" ", max(0, width-ansi.StringWidth(value)))
}

func padRight(value string, width int) string {
	value = safe(value)
	w := ansi.StringWidth(value)
	if w >= width {
		return value
	}
	return strings.Repeat(" ", width-w) + value
}

func titleCaseBasis(basis string) string {
	b := strings.ToLower(strings.TrimSpace(basis))
	switch b {
	case "cash":
		return "Cash"
	case "accrual":
		return "Accrual"
	case "":
		return ""
	default:
		return strings.ToUpper(b[:1]) + b[1:]
	}
}

func (m *Model) bookCurrency() string {
	if m.Data.Reports.Currency != "" {
		return m.Data.Reports.Currency
	}
	if m.Data.Accounts.Currency != "" {
		return m.Data.Accounts.Currency
	}
	if m.Data.Book.Setup != nil && m.Data.Book.Setup.Currency != "" {
		return m.Data.Book.Setup.Currency
	}
	return "USD"
}

func (m *Model) bookBasis() string {
	if m.Data.Reports.Basis != "" {
		return titleCaseBasis(string(m.Data.Reports.Basis))
	}
	if m.Data.Book.Setup != nil && m.Data.Book.Setup.Basis != nil {
		return titleCaseBasis(*m.Data.Book.Setup.Basis)
	}
	return ""
}

func (m *Model) renderAmount(raw, currency string) string {
	formatted := formatFigure(raw, currency)
	if isZeroAmount(raw) {
		return m.Theme.ZeroAmount.Render(formatted)
	}
	return m.Theme.AmountStyle.Render(formatted)
}

func (m *Model) renderRowSelect(value string, selected bool) string {
	if selected {
		if m.NoColor {
			return "> " + value
		}
		return m.Theme.SelectedRow.Render("  " + value)
	}
	return "  " + value
}

func (m *Model) headerHeight() int {
	if m.Mode != "unauthenticated" && m.Data.Book.Setup != nil {
		return 3
	}
	return 2
}

func (m *Model) bodyAvailable() int {
	return max(1, m.Height-m.headerHeight()-3)
}

// colWidth returns the guaranteed table cell width (content width + 2 horizontal
// padding) so neither header nor any cell in col is ever truncated.
func colWidth(header string, rows [][]string, col, minContent int) int {
	best := max(minContent, ansi.StringWidth(header))
	for _, row := range rows {
		if col < len(row) {
			if cw := ansi.StringWidth(row[col]); cw > best {
				best = cw
			}
		}
	}
	return best + 2
}

func (m *Model) newTable(w int, border lipgloss.Border) *table.Table {
	return table.New().
		Border(border).
		BorderTop(false).
		BorderLeft(false).
		BorderRight(false).
		BorderColumn(false).
		BorderHeader(true).
		BorderBottom(true).
		BorderStyle(m.Theme.DividerStyle).
		Wrap(false).
		Width(w)
}

func sliceWithMore(lines []string, offset, available int, muted lipgloss.Style) []string {
	if len(lines) <= available {
		return lines
	}
	maxScroll := len(lines) - available
	off := min(max(0, offset), maxScroll)
	if off+available < len(lines) && available >= 2 {
		out := make([]string, 0, available)
		out = append(out, lines[off:off+available-1]...)
		out = append(out, muted.Render("  ↓ more"))
		return out
	}
	return lines[off:min(len(lines), off+available)]
}

func (m *Model) renderHeader() []string {
	w := max(20, m.Width-2)
	bookName := safe(m.displayBusinessName())

	left := m.Theme.Wordmark.Render("RASTRATA")
	if bookName != "" {
		nameBudget := max(10, w-36)
		if m.Width < 60 {
			nameBudget = max(8, w-14)
		}
		left += "   " + m.Theme.InkStyle.Render(clip(bookName, nameBudget))
	}

	rightParts := []string{}
	if m.Data.Book.Setup != nil && m.Width >= 60 {
		if cur := m.bookCurrency(); cur != "" {
			rightParts = append(rightParts, cur)
		}
		if basis := m.bookBasis(); basis != "" {
			rightParts = append(rightParts, basis)
		}
		if m.isReadOnly() {
			rightParts = append(rightParts, "Read-only")
		}
	}
	right := m.Theme.MutedStyle.Render(strings.Join(rightParts, "  "))

	gap := max(2, w-ansi.StringWidth(left)-ansi.StringWidth(right))
	masthead := left
	if len(rightParts) > 0 && ansi.StringWidth(left)+2+ansi.StringWidth(right) <= w {
		masthead = left + strings.Repeat(" ", gap) + right
	}

	lines := []string{masthead}

	if m.Mode != "unauthenticated" && m.Data.Book.Setup != nil {
		names := []string{"Home", "Transactions", "Accounts", "Reports"}
		if m.Width < 62 {
			names = []string{"Home", "Tx", "Accts", "Reports"}
		}
		toReview := m.inboxToReviewCount()
		var nav strings.Builder
		for i, name := range names {
			if i > 0 {
				sep := "    "
				if m.Width < 62 {
					sep = "  "
				}
				nav.WriteString(sep)
			}
			label := fmt.Sprintf("%d %s", i+1, name)
			var rendered string
			if i == m.Area && m.Mode == "list" {
				if m.NoColor {
					rendered = "[" + label + "]"
				} else {
					rendered = m.Theme.TabActive.Render(label)
				}
			} else {
				rendered = m.Theme.TabInactive.Render(label)
			}
			if i == areaTransactions && toReview > 0 {
				badgeText := fmt.Sprintf("%d", toReview)
				if m.NoColor {
					rendered += " (" + badgeText + ")"
				} else {
					rendered += " " + m.Theme.AttentionCell.Render(badgeText)
				}
			}
			nav.WriteString(rendered)
		}
		lines = append(lines, nav.String())
	}

	lines = append(lines, m.Theme.HeavyRule(w))
	return lines
}

func (m *Model) View() tea.View {
	// Operate on a shallow copy so View() is 100% pure with zero side effects on m.
	vm := *m
	if vm.Theme.IsDark != vm.IsDark || vm.Theme.NoColor != vm.NoColor || (!vm.NoColor && vm.Theme.Ink == nil) {
		vm.Theme = NewTheme(vm.IsDark, vm.NoColor)
		vm.Help.Styles = vm.Theme.HelpStyles()
		vm.Spinner.Style = vm.Theme.SpinnerStyle
	}

	w := max(20, vm.Width-2)
	vm.Help.SetWidth(w)

	header := vm.renderHeader()
	body := vm.body()

	// Footer is 3 lines: hairline, notice/busy line, Bubbles v2 help bar.
	const footerLines = 3
	available := max(1, vm.Height-len(header)-footerLines)

	start := 0
	if vm.Mode == "form" && vm.Form != nil {
		inputLine := vm.Form.Focus*2 + 4
		if inputLine >= available {
			start = max(0, inputLine-available+1)
		}
	}
	if len(body) > available {
		body = body[min(start, len(body)-1):min(len(body), start+available)]
	}
	for len(body) < available {
		body = append(body, "")
	}

	statusLine := vm.renderStatusLine(w)
	helpLine := vm.Help.View(vm.activeKeyMap())

	footer := []string{
		vm.Theme.Hairline(w),
		statusLine,
		helpLine,
	}

	all := make([]string, 0, len(header)+len(body)+len(footer))
	all = append(all, header...)
	all = append(all, body...)
	all = append(all, footer...)

	view := tea.NewView(strings.Join(all, "\n"))
	view.AltScreen = true
	if vm.Busy {
		view.ProgressBar = tea.NewProgressBar(tea.ProgressBarIndeterminate, 0)
	}

	windowTitle := "Rastrata"
	if name := vm.displayBusinessName(); name != "" {
		windowTitle = "Rastrata  " + safe(name)
	}
	view.WindowTitle = windowTitle

	if vm.Mode == "form" && vm.Form != nil && !vm.Busy {
		f := vm.Form
		cursor := f.Fields[f.Focus].Input.Cursor()
		if cursor != nil {
			cursor.X += 4
			cursor.Y = len(header) + f.Focus*2 + 4 - start
			if cursor.Y >= len(header) && cursor.Y < len(header)+available {
				view.Cursor = cursor
			}
		}
	} else if vm.Mode == "picker" && vm.Picker != nil && !vm.Busy {
		cursor := vm.Picker.Search.Cursor()
		if cursor != nil {
			cursor.X += 2
			cursor.Y = len(header) + 1
			if cursor.Y >= len(header) && cursor.Y < len(header)+available {
				view.Cursor = cursor
			}
		}
	}

	return view
}

func (m *Model) renderStatusLine(width int) string {
	if m.Busy {
		if !m.Loaded && m.Data.Book.Setup == nil && m.Mode == "list" {
			return ""
		}
		label := m.BusyLabel
		if label == "" {
			label = "Working"
		}
		text := m.Spinner.View() + " " + label
		if m.ActiveWrite {
			text += "  Esc stops waiting; submitted writes may still complete."
		}
		return clip(text, width)
	}
	if m.Notice == "" {
		return ""
	}
	text := clip(safe(m.Notice), width)
	switch m.NoticeTone {
	case "error":
		return m.Theme.ErrorStyle.Render(text)
	case "attention":
		return m.Theme.AttentionText.Render(text)
	case "ok":
		return m.Theme.InkStyle.Render(text)
	default:
		return m.Theme.MutedStyle.Render(text)
	}
}

func (m *Model) body() []string {
	switch m.Mode {
	case "unauthenticated":
		return m.unauthenticatedView()
	case "form":
		return m.formContent()
	case "recovery":
		return []string{
			m.Theme.ErrorStyle.Render("RESULT UNKNOWN"),
			"",
			m.Theme.InkStyle.Render("Operation " + safe(m.LastOperationID)),
			"",
			"The client stopped waiting. The server may have completed the write.",
			"Press o to inspect its retained disposition, or u to resend the exact original request.",
			"No rollback is claimed. Keep the same endpoint, book, and request journal.",
		}
	case "review":
		return append([]string{m.Theme.Title.Render("REVIEW  " + humanPlanKind(m.Plan.Kind))}, strings.Split(m.Detail.View(), "\n")...)
	case "picker":
		return m.pickerContent()
	case "detail", "help":
		return append([]string{m.Theme.Title.Render(safe(m.DetailTitle))}, strings.Split(m.Detail.View(), "\n")...)
	case "leave":
		return []string{
			m.Theme.Title.Render("Leave this editor?"),
			"",
			"Unsaved edits will be discarded. Any previously saved draft remains in the book.",
			"",
			m.Theme.MutedStyle.Render("y leave    n keep editing"),
		}
	case "discard":
		return []string{
			m.Theme.Title.Render("Discard selected draft?"),
			"",
			"Only an editable draft can be discarded. No posted accounting record is deleted.",
			"",
			m.Theme.MutedStyle.Render("y discard    n cancel"),
		}
	case "periods":
		return m.periodsView()
	}

	if m.Data.Book.Setup == nil {
		if !m.Loaded && m.Busy {
			return []string{
				m.Spinner.View() + " " + m.Theme.InkStyle.Render("Loading your books..."),
			}
		}
		if !m.Loaded && m.LoadError != "" {
			w := max(20, m.Width-2)
			return []string{
				m.Theme.Title.Render("Could not connect to Rastrata"),
				"",
				m.Theme.InkStyle.Render(clip(safe(m.LoadError), w)),
				"",
				m.Theme.MutedStyle.Render("r retry   e details   q quit"),
			}
		}
		if !m.Loaded {
			return []string{
				m.Theme.Title.Render("Not connected"),
				"",
				"Press r to connect.",
			}
		}
		if !m.canSetupBook() {
			return []string{
				m.Theme.Title.Render("Book setup not finished"),
				"",
				"This business has not finished setup yet. Complete setup in Rastrata, then press r to refresh.",
			}
		}
		return []string{
			m.Theme.Title.Render("Set up your book"),
			"",
			"Press r to open book setup.",
		}
	}

	switch m.Area {
	case areaHome:
		return m.homeView()
	case areaTransactions:
		return m.transactionsView()
	case areaAccounts:
		return m.accountsView()
	case areaReports:
		return m.reportsView()
	}
	return nil
}

func (m *Model) unauthenticatedView() []string {
	reason := strings.TrimSpace(m.AuthReason)
	if reason == "" {
		reason = "Sign in to open your books."
	}
	lines := []string{
		m.Theme.Title.Render("Connect to Rastrata"),
		"",
		m.Theme.InkStyle.Render(safe(reason)),
		"",
	}
	if m.Width < 56 {
		lines = append(lines,
			m.Theme.MutedStyle.Render("Local terminal"),
			"  "+m.Theme.FocusStyle.Render("rastrata login"),
			"",
			m.Theme.MutedStyle.Render("SSH or remote session"),
			"  "+m.Theme.FocusStyle.Render("rastrata connect <CODE>"),
		)
	} else {
		lines = append(lines,
			m.Theme.MutedStyle.Render(pad("Local terminal", 22))+m.Theme.FocusStyle.Render("rastrata login"),
			m.Theme.MutedStyle.Render(pad("SSH or remote", 22))+m.Theme.FocusStyle.Render("rastrata connect <CODE>"),
		)
	}
	lines = append(lines, "", m.Theme.MutedStyle.Render("Press r after signing in to connect."))
	return lines
}

func (m *Model) window(count, selected, reserved, linesPerRow int) (int, int) {
	rows := max(1, (m.Height-6-reserved)/max(1, linesPerRow))
	if count == 0 {
		return 0, 0
	}
	selected = min(max(0, selected), count-1)
	start := max(0, selected-rows+1)
	return start, min(count, start+rows)
}

// ---------------------------------------------------------------------------
// Place 1: Home
// ---------------------------------------------------------------------------

func (m *Model) homeMaxScroll() int {
	if m.Data.Book.Setup == nil {
		return 0
	}
	lines, _ := m.homeBodyLines()
	return max(0, len(lines)-m.bodyAvailable())
}

func (m *Model) homeView() []string {
	lines, _ := m.homeBodyLines()
	return sliceWithMore(lines, m.HomeScroll, m.bodyAvailable(), m.Theme.MutedStyle)
}

func (m *Model) homeBodyLines() ([]string, int) {
	w := max(20, m.Width-2)
	cur := m.bookCurrency()
	lines := []string{}
	selectedLine := -1

	toReview := m.inboxToReviewCount()
	bannerOffset := 0
	if toReview > 0 {
		bannerOffset = 1
		badge := fmt.Sprintf("%d to review", toReview)
		bannerSelected := m.Cursor[areaHome] == 0
		if bannerSelected {
			selectedLine = len(lines)
		}
		if m.NoColor {
			prefix := "  "
			if bannerSelected {
				prefix = "> "
			}
			lines = append(lines, prefix+"["+badge+"]  Transactions waiting for review  (Enter / 2)", "")
		} else if bannerSelected {
			lines = append(lines, "> "+m.Theme.AttentionCell.Render(badge)+"  "+m.Theme.SelectedRow.Render("Transactions waiting for review")+"  "+m.Theme.LinkStyle.Render("Enter / 2"), "")
		} else {
			lines = append(lines, "  "+m.Theme.AttentionCell.Render(badge)+"  "+m.Theme.InkStyle.Render("Transactions waiting for review")+"  "+m.Theme.MutedStyle.Render("2"), "")
		}
	}

	cashRaw := m.cashTotal()
	inRaw := m.Data.Reports.ProfitAndLoss.Revenue
	outRaw := m.Data.Reports.ProfitAndLoss.Expenses
	netRaw := m.Data.Reports.ProfitAndLoss.NetIncome

	kpiVals := []string{
		formatMoney(cashRaw, cur),
		formatMoney(inRaw, cur),
		formatMoney(outRaw, cur),
		formatMoney(netRaw, cur),
	}
	kpiHeaders := []string{"CASH", "MONEY IN", "MONEY OUT", "NET PROFIT"}
	kpiRaws := []string{cashRaw, inRaw, outRaw, netRaw}
	kpiMinTotal := 0
	for i := range kpiHeaders {
		kpiMinTotal += max(ansi.StringWidth(kpiHeaders[i]), ansi.StringWidth(kpiVals[i])) + 2
	}

	if m.Width >= 72 && kpiMinTotal <= w {
		t := m.newTable(w, m.Theme.LedgerBorder()).
			Headers(kpiHeaders...).
			Rows(kpiVals).
			StyleFunc(func(row, col int) lipgloss.Style {
				if row == table.HeaderRow {
					return m.Theme.TableHeader.Padding(0, 1)
				}
				st := m.Theme.Title.Padding(0, 1)
				if col >= 0 && col < len(kpiRaws) && isZeroAmount(kpiRaws[col]) {
					st = m.Theme.ZeroAmount.Padding(0, 1)
				}
				return st
			})
		lines = append(lines, strings.Split(t.Render(), "\n")...)
	} else {
		lines = append(lines,
			m.Theme.SectionLabel.Render("SUMMARY"),
			"  "+pad("Cash", 14)+m.renderAmount(cashRaw, cur),
			"  "+pad("Money in", 14)+m.renderAmount(inRaw, cur),
			"  "+pad("Money out", 14)+m.renderAmount(outRaw, cur),
			"  "+pad("Net profit", 14)+m.renderAmount(netRaw, cur),
			m.Theme.Hairline(w),
		)
	}

	lines = append(lines, "", m.Theme.SectionLabel.Render("ACCOUNTS"))

	accounts := m.homeAccounts()
	if len(accounts) == 0 {
		lines = append(lines, m.Theme.MutedStyle.Render("No accounts yet. Press 3 to view accounts."))
		return lines, selectedLine
	}

	acctCursor := m.Cursor[areaHome] - bannerOffset
	rows := make([][]string, 0, len(accounts))
	raws := make([]string, 0, len(accounts))
	for i, a := range accounts {
		marker := "  "
		if i == acctCursor {
			marker = "> "
		}
		rows = append(rows, []string{
			marker + safe(a.Code),
			safe(a.Name),
			formatFigure(a.Balance, cur),
		})
		raws = append(raws, a.Balance)
	}

	balHdr := "BALANCE, " + cur
	codeW := colWidth("CODE", rows, 0, 6)
	amtW := colWidth(balHdr, rows, 2, 12)
	nameBudget := w - codeW - amtW - 2

	if m.Width >= 72 && nameBudget >= 10 {
		for i := range rows {
			rows[i][1] = clip(rows[i][1], nameBudget)
		}
		if acctCursor >= 0 && acctCursor < len(accounts) {
			selectedLine = len(lines) + 2 + acctCursor // header + rule + row index
		}
		tbl := m.newTable(w, m.Theme.LedgerBorder()).
			Headers("CODE", "ACCOUNT", balHdr).
			Rows(rows...).
			StyleFunc(func(row, col int) lipgloss.Style {
				if row == table.HeaderRow {
					st := m.Theme.TableHeader.Padding(0, 1)
					if col == 0 {
						st = st.Width(codeW)
					} else if col == 2 {
						st = st.Width(amtW).Align(lipgloss.Right)
					}
					return st
				}
				st := m.Theme.InkStyle.Padding(0, 1)
				if col == 0 {
					st = st.Width(codeW)
				} else if col == 2 {
					st = st.Width(amtW).Align(lipgloss.Right)
					if row >= 0 && row < len(raws) && isZeroAmount(raws[row]) {
						st = m.Theme.ZeroAmount.Padding(0, 1).Width(amtW).Align(lipgloss.Right)
					}
				}
				if row == acctCursor && !m.NoColor {
					st = m.Theme.SelectedRow.Padding(0, 1)
					if col == 0 {
						st = st.Width(codeW)
					} else if col == 2 {
						st = st.Width(amtW).Align(lipgloss.Right)
					}
				}
				return st
			})
		lines = append(lines, strings.Split(tbl.Render(), "\n")...)
	} else {
		for i, a := range accounts {
			if i == acctCursor {
				selectedLine = len(lines)
			}
			lines = append(lines,
				m.renderRowSelect(safe(a.Code)+"  "+clip(a.Name, max(10, m.Width-12)), i == acctCursor),
				"    "+m.renderAmount(a.Balance, cur),
			)
		}
	}

	return lines, selectedLine
}

// ---------------------------------------------------------------------------
// Place 2: Transactions (For review | Posted | Drafts)
// ---------------------------------------------------------------------------

func (m *Model) transactionsView() []string {
	w := max(20, m.Width-2)
	cur := m.bookCurrency()

	subNames := []string{"For review", "Posted", "Drafts"}
	toReview := m.inboxToReviewCount()
	draftCount := m.Data.Drafts.Count
	if draftCount == 0 {
		draftCount = len(m.Data.Drafts.Drafts)
	}

	parts := make([]string, 0, len(subNames))
	for i, name := range subNames {
		var label string
		if i == m.TxView {
			if m.NoColor {
				label = "[" + name + "]"
			} else {
				label = m.Theme.SubTabActive.Render(name)
			}
		} else {
			label = m.Theme.SubTabInactive.Render(name)
		}
		if i == txForReview && toReview > 0 {
			if m.NoColor {
				label += fmt.Sprintf(" (%d)", toReview)
			} else {
				label += " " + m.Theme.AttentionCell.Render(fmt.Sprintf("%d", toReview))
			}
		} else if i == txDrafts && draftCount > 0 {
			label += " " + m.Theme.MutedStyle.Render(fmt.Sprintf("(%d)", draftCount))
		}
		parts = append(parts, label)
	}

	subBar := strings.Join(parts, "    ")
	if m.Width < 60 {
		subBar = strings.Join(parts, "  ")
	}

	pageInfo := ""
	switch m.TxView {
	case txForReview:
		if m.Data.Inbox.PageSize > 0 && m.Data.Inbox.Count > m.Data.Inbox.PageSize {
			totalPages := (m.Data.Inbox.Count + m.Data.Inbox.PageSize - 1) / m.Data.Inbox.PageSize
			pageInfo = fmt.Sprintf("Page %d of %d", m.TxPages[txForReview], totalPages)
		}
	case txPosted:
		if m.Data.Journal.PageSize > 0 && m.Data.Journal.Count > m.Data.Journal.PageSize {
			totalPages := (m.Data.Journal.Count + m.Data.Journal.PageSize - 1) / m.Data.Journal.PageSize
			pageInfo = fmt.Sprintf("Page %d of %d", m.TxPages[txPosted], totalPages)
		}
	case txDrafts:
		if m.Data.Drafts.PageSize > 0 && m.Data.Drafts.Count > m.Data.Drafts.PageSize {
			totalPages := (m.Data.Drafts.Count + m.Data.Drafts.PageSize - 1) / m.Data.Drafts.PageSize
			pageInfo = fmt.Sprintf("Page %d of %d", m.TxPages[txDrafts], totalPages)
		}
	}

	if pageInfo != "" && ansi.StringWidth(subBar)+2+len(pageInfo) <= w {
		subBar += strings.Repeat(" ", w-ansi.StringWidth(subBar)-len(pageInfo)) + m.Theme.MutedStyle.Render(pageInfo)
	}

	lines := []string{subBar, ""}

	switch m.TxView {
	case txForReview:
		return append(lines, m.inboxTable(w, cur)...)
	case txPosted:
		if m.JournalSearch != "" {
			lines = append(lines, m.Theme.MutedStyle.Render("Filter: "+safe(m.JournalSearch)), "")
		}
		return append(lines, m.postedTable(w, cur)...)
	default:
		return append(lines, m.draftsTable(w, cur)...)
	}
}

func (m *Model) inboxTable(w int, cur string) []string {
	items := m.Data.Inbox.Items
	if len(items) == 0 {
		return []string{m.Theme.MutedStyle.Render("Nothing waiting for review.")}
	}

	if m.Width >= 72 {
		start, end := m.window(len(items), m.Cursor[areaTransactions], 5, 1)
		rows := make([][]string, 0, end-start)
		raws := make([]string, 0, end-start)
		suggested := make([]bool, 0, end-start)
		for i := start; i < end; i++ {
			item := items[i]
			marker := "  "
			if i == m.Cursor[areaTransactions] {
				marker = "> "
			}
			merchant := item.Line.Description
			if item.Line.Counterparty != nil && strings.TrimSpace(*item.Line.Counterparty) != "" {
				merchant = *item.Line.Counterparty
			}
			cat := "Needs category"
			hasSug := false
			if sug := m.suggestionLabel(item); sug != "" {
				cat = sug
				hasSug = true
			}
			itemCur := item.Line.Currency
			if itemCur == "" {
				itemCur = cur
			}
			rows = append(rows, []string{
				marker + safe(item.Line.Date),
				safe(merchant),
				safe(cat),
				formatFigure(item.Line.Amount, itemCur),
			})
			raws = append(raws, item.Line.Amount)
			suggested = append(suggested, hasSug)
		}
		amtHdr := "AMOUNT, " + cur
		dateW := colWidth("DATE", rows, 0, 12)
		amtW := colWidth(amtHdr, rows, 3, 12)
		rem := w - dateW - amtW
		if rem >= 20 {
			catW := max(12, min(26, rem*40/100))
			catBudget := max(8, catW-2)
			merchBudget := max(8, rem-catW-2)
			for i := range rows {
				rows[i][1] = clip(rows[i][1], merchBudget)
				rows[i][2] = clip(rows[i][2], catBudget)
			}
			selRow := m.Cursor[areaTransactions] - start
			tbl := m.newTable(w, m.Theme.LedgerBorder()).
				Headers("DATE", "MERCHANT", "CATEGORY", amtHdr).
				Rows(rows...).
				StyleFunc(func(row, col int) lipgloss.Style {
					if row == table.HeaderRow {
						st := m.Theme.TableHeader.Padding(0, 1)
						switch col {
						case 0:
							st = st.Width(dateW)
						case 2:
							st = st.Width(catW)
						case 3:
							st = st.Width(amtW).Align(lipgloss.Right)
						}
						return st
					}
					st := m.Theme.InkStyle.Padding(0, 1)
					switch col {
					case 0:
						st = st.Width(dateW)
					case 2:
						if row >= 0 && row < len(suggested) && suggested[row] {
							st = m.Theme.LinkStyle.Padding(0, 1).Width(catW)
						} else {
							st = m.Theme.MutedStyle.Padding(0, 1).Width(catW)
						}
					case 3:
						st = st.Width(amtW).Align(lipgloss.Right)
						if row >= 0 && row < len(raws) && isZeroAmount(raws[row]) {
							st = m.Theme.ZeroAmount.Padding(0, 1).Width(amtW).Align(lipgloss.Right)
						}
					}
					if row == selRow && !m.NoColor {
						st = m.Theme.SelectedRow.Padding(0, 1)
						switch col {
						case 0:
							st = st.Width(dateW)
						case 2:
							st = st.Width(catW)
						case 3:
							st = st.Width(amtW).Align(lipgloss.Right)
						}
					}
					return st
				})
			return strings.Split(tbl.Render(), "\n")
		}
	}

	start, end := m.window(len(items), m.Cursor[areaTransactions], 5, 3)
	lines := []string{}
	for i := start; i < end; i++ {
		item := items[i]
		merchant := item.Line.Description
		if item.Line.Counterparty != nil && strings.TrimSpace(*item.Line.Counterparty) != "" {
			merchant = *item.Line.Counterparty
		}
		cat := "Needs category"
		if sug := m.suggestionLabel(item); sug != "" {
			cat = sug
		}
		itemCur := item.Line.Currency
		if itemCur == "" {
			itemCur = cur
		}
		lines = append(lines,
			m.renderRowSelect(safe(item.Line.Date)+"  "+clip(merchant, max(10, m.Width-18)), i == m.Cursor[areaTransactions]),
			"    "+m.Theme.MutedStyle.Render(clip(cat, max(10, m.Width-6))),
			"    "+m.renderAmount(item.Line.Amount, itemCur),
		)
	}
	return lines
}

func (m *Model) postedTable(w int, cur string) []string {
	entries := m.Data.Journal.Entries
	if len(entries) == 0 {
		if m.JournalSearch != "" {
			return []string{m.Theme.MutedStyle.Render("No posted transactions match this filter.")}
		}
		return []string{m.Theme.MutedStyle.Render("No posted transactions yet. Press n to create a draft.")}
	}

	if m.Width >= 72 {
		start, end := m.window(len(entries), m.Cursor[areaTransactions], 6, 1)
		rows := make([][]string, 0, end-start)
		raws := make([]string, 0, end-start)
		for i := start; i < end; i++ {
			e := entries[i]
			marker := "  "
			if i == m.Cursor[areaTransactions] {
				marker = "> "
			}
			desc := ""
			if e.Description != nil && strings.TrimSpace(*e.Description) != "" {
				desc = *e.Description
			}
			rows = append(rows, []string{
				marker + safe(e.Date),
				safe(e.Reference),
				safe(desc),
				formatFigure(e.Amount, cur),
			})
			raws = append(raws, e.Amount)
		}
		amtHdr := "AMOUNT, " + cur
		dateW := colWidth("DATE", rows, 0, 12)
		amtW := colWidth(amtHdr, rows, 3, 12)
		rem := w - dateW - amtW
		if rem >= 20 {
			refW := max(11, min(18, rem*32/100))
			refBudget := max(6, refW-2)
			descBudget := max(8, rem-refW-2)
			for i := range rows {
				rows[i][1] = clip(rows[i][1], refBudget)
				rows[i][2] = clip(rows[i][2], descBudget)
			}
			selRow := m.Cursor[areaTransactions] - start
			tbl := m.newTable(w, m.Theme.LedgerBorder()).
				Headers("DATE", "REFERENCE", "DESCRIPTION", amtHdr).
				Rows(rows...).
				StyleFunc(func(row, col int) lipgloss.Style {
					if row == table.HeaderRow {
						st := m.Theme.TableHeader.Padding(0, 1)
						switch col {
						case 0:
							st = st.Width(dateW)
						case 1:
							st = st.Width(refW)
						case 3:
							st = st.Width(amtW).Align(lipgloss.Right)
						}
						return st
					}
					st := m.Theme.InkStyle.Padding(0, 1)
					switch col {
					case 0:
						st = st.Width(dateW)
					case 1:
						st = st.Width(refW)
					case 3:
						st = st.Width(amtW).Align(lipgloss.Right)
						if row >= 0 && row < len(raws) && isZeroAmount(raws[row]) {
							st = m.Theme.ZeroAmount.Padding(0, 1).Width(amtW).Align(lipgloss.Right)
						}
					}
					if row == selRow && !m.NoColor {
						st = m.Theme.SelectedRow.Padding(0, 1)
						switch col {
						case 0:
							st = st.Width(dateW)
						case 1:
							st = st.Width(refW)
						case 3:
							st = st.Width(amtW).Align(lipgloss.Right)
						}
					}
					return st
				})
			return strings.Split(tbl.Render(), "\n")
		}
	}

	start, end := m.window(len(entries), m.Cursor[areaTransactions], 6, 2)
	lines := []string{}
	for i := start; i < end; i++ {
		e := entries[i]
		lines = append(lines,
			m.renderRowSelect(safe(e.Date)+"  "+clip(e.Reference, max(10, m.Width-18)), i == m.Cursor[areaTransactions]),
			"    "+m.renderAmount(e.Amount, cur),
		)
	}
	return lines
}

func (m *Model) draftsTable(w int, cur string) []string {
	drafts := m.Data.Drafts.Drafts
	if len(drafts) == 0 {
		return []string{m.Theme.MutedStyle.Render("No saved drafts. Press n to create a journal draft.")}
	}

	if m.Width >= 72 {
		start, end := m.window(len(drafts), m.Cursor[areaTransactions], 5, 1)
		rows := make([][]string, 0, end-start)
		statuses := make([]string, 0, end-start)
		for i := start; i < end; i++ {
			d := drafts[i]
			marker := "  "
			if i == m.Cursor[areaTransactions] {
				marker = "> "
			}
			state := ""
			if d.Status != "draft" {
				state = d.Status
			}
			rows = append(rows, []string{
				marker + safe(d.Data.Date),
				safe(d.Data.Reference),
				safe(d.Data.Narration),
				fmt.Sprintf("v%d", d.Version),
				state,
			})
			statuses = append(statuses, d.Status)
		}
		dateW := colWidth("DATE", rows, 0, 12)
		revW := colWidth("REV", rows, 3, 3)
		stateW := colWidth("", rows, 4, 0)
		rem := w - dateW - revW - stateW
		if rem >= 20 {
			refW := max(11, min(18, rem*32/100))
			refBudget := max(6, refW-2)
			narrBudget := max(8, rem-refW-2)
			for i := range rows {
				rows[i][1] = clip(rows[i][1], refBudget)
				rows[i][2] = clip(rows[i][2], narrBudget)
			}
			selRow := m.Cursor[areaTransactions] - start
			tbl := m.newTable(w, m.Theme.LedgerBorder()).
				Headers("DATE", "REFERENCE", "NARRATION", "REV", "").
				Rows(rows...).
				StyleFunc(func(row, col int) lipgloss.Style {
					if row == table.HeaderRow {
						st := m.Theme.TableHeader.Padding(0, 1)
						switch col {
						case 0:
							st = st.Width(dateW)
						case 1:
							st = st.Width(refW)
						case 3:
							st = st.Width(revW).Align(lipgloss.Right)
						case 4:
							st = st.Width(stateW)
						}
						return st
					}
					st := m.Theme.InkStyle.Padding(0, 1)
					switch col {
					case 0:
						st = st.Width(dateW)
					case 1:
						st = st.Width(refW)
					case 3:
						st = m.Theme.MutedStyle.Padding(0, 1).Width(revW).Align(lipgloss.Right)
					case 4:
						if row >= 0 && row < len(statuses) {
							switch statuses[row] {
							case "rejected":
								st = m.Theme.ErrorStyle.Padding(0, 1).Width(stateW)
							case "posting":
								st = m.Theme.AttentionText.Padding(0, 1).Width(stateW)
							default:
								st = m.Theme.MutedStyle.Padding(0, 1).Width(stateW)
							}
						} else {
							st = st.Width(stateW)
						}
					}
					if row == selRow && !m.NoColor {
						st = m.Theme.SelectedRow.Padding(0, 1)
						switch col {
						case 0:
							st = st.Width(dateW)
						case 1:
							st = st.Width(refW)
						case 3:
							st = st.Width(revW).Align(lipgloss.Right)
						case 4:
							st = st.Width(stateW)
						}
					}
					return st
				})
			return strings.Split(tbl.Render(), "\n")
		}
	}

	start, end := m.window(len(drafts), m.Cursor[areaTransactions], 5, 2)
	lines := []string{}
	for i := start; i < end; i++ {
		d := drafts[i]
		meta := fmt.Sprintf("v%d", d.Version)
		if d.Status != "draft" {
			meta += "  " + d.Status
		}
		lines = append(lines,
			m.renderRowSelect(safe(d.Data.Date)+"  "+clip(d.Data.Reference, max(10, m.Width-18)), i == m.Cursor[areaTransactions]),
			"    "+m.Theme.MutedStyle.Render(meta),
		)
	}
	return lines
}

// ---------------------------------------------------------------------------
// Place 3: Accounts (Chart of accounts + Account activity drill-through)
// ---------------------------------------------------------------------------

func (m *Model) accountsView() []string {
	if m.Data.Activity != nil {
		return m.activityView()
	}

	w := max(20, m.Width-2)
	cur := m.bookCurrency()

	groupNames := []string{"All", "Assets", "Liabilities", "Equity", "Income", "Expenses"}
	parts := make([]string, 0, len(groupNames))
	for i, name := range groupNames {
		if i == m.AccountGroup {
			if m.NoColor {
				parts = append(parts, "["+name+"]")
			} else {
				parts = append(parts, m.Theme.SubTabActive.Render(name))
			}
		} else {
			parts = append(parts, m.Theme.SubTabInactive.Render(name))
		}
	}
	sep := "   "
	if m.Width < 68 {
		sep = " "
	}
	lines := []string{strings.Join(parts, sep)}
	if m.AccountSearch != "" {
		lines = append(lines, m.Theme.MutedStyle.Render("Filter: "+safe(m.AccountSearch)))
	}
	lines = append(lines, "")

	accounts := m.accounts()
	if len(accounts) == 0 {
		lines = append(lines, m.Theme.MutedStyle.Render("No matching accounts."))
		return lines
	}

	if m.Width >= 72 {
		start, end := m.window(len(accounts), m.Cursor[areaAccounts], len(lines)+3, 1)
		rows := make([][]string, 0, end-start)
		raws := make([]string, 0, end-start)
		closedFlags := make([]bool, 0, end-start)
		for i := start; i < end; i++ {
			a := accounts[i]
			marker := "  "
			if i == m.Cursor[areaAccounts] {
				marker = "> "
			}
			name := safe(a.Name)
			if a.ClosedOn != nil {
				name += " (closed)"
			}
			rows = append(rows, []string{
				marker + safe(a.Code),
				name,
				roleDisplayName(a.Role),
				formatFigure(a.Balance, cur),
			})
			raws = append(raws, a.Balance)
			closedFlags = append(closedFlags, a.ClosedOn != nil)
		}
		balHdr := "BALANCE, " + cur
		codeW := colWidth("CODE", rows, 0, 6)
		typeW := colWidth("TYPE", rows, 2, 7)
		amtW := colWidth(balHdr, rows, 3, 12)
		nameBudget := w - codeW - typeW - amtW - 2
		if nameBudget >= 10 {
			for i := range rows {
				rows[i][1] = clip(rows[i][1], nameBudget)
			}
			selRow := m.Cursor[areaAccounts] - start
			tbl := m.newTable(w, m.Theme.LedgerBorder()).
				Headers("CODE", "ACCOUNT", "TYPE", balHdr).
				Rows(rows...).
				StyleFunc(func(row, col int) lipgloss.Style {
					if row == table.HeaderRow {
						st := m.Theme.TableHeader.Padding(0, 1)
						switch col {
						case 0:
							st = st.Width(codeW)
						case 2:
							st = st.Width(typeW)
						case 3:
							st = st.Width(amtW).Align(lipgloss.Right)
						}
						return st
					}
					st := m.Theme.InkStyle.Padding(0, 1)
					if row >= 0 && row < len(closedFlags) && closedFlags[row] && col < 3 {
						st = m.Theme.MutedStyle.Padding(0, 1)
					}
					switch col {
					case 0:
						st = st.Width(codeW)
					case 2:
						st = m.Theme.MutedStyle.Padding(0, 1).Width(typeW)
					case 3:
						st = st.Width(amtW).Align(lipgloss.Right)
						if row >= 0 && row < len(raws) && isZeroAmount(raws[row]) {
							st = m.Theme.ZeroAmount.Padding(0, 1).Width(amtW).Align(lipgloss.Right)
						}
					}
					if row == selRow && !m.NoColor {
						st = m.Theme.SelectedRow.Padding(0, 1)
						switch col {
						case 0:
							st = st.Width(codeW)
						case 2:
							st = st.Width(typeW)
						case 3:
							st = st.Width(amtW).Align(lipgloss.Right)
						}
					}
					return st
				})
			lines = append(lines, strings.Split(tbl.Render(), "\n")...)
			return lines
		}
	}

	start, end := m.window(len(accounts), m.Cursor[areaAccounts], len(lines)+3, 2)
	for i := start; i < end; i++ {
		a := accounts[i]
		name := safe(a.Name)
		if a.ClosedOn != nil {
			name += " (closed)"
		}
		lines = append(lines,
			m.renderRowSelect(safe(a.Code)+"  "+clip(name, max(10, m.Width-12)), i == m.Cursor[areaAccounts]),
			"    "+m.Theme.MutedStyle.Render(pad(roleDisplayName(a.Role), 12))+m.renderAmount(a.Balance, cur),
		)
	}

	return lines
}

func roleDisplayName(role string) string {
	switch strings.ToLower(role) {
	case "asset":
		return "Asset"
	case "liability":
		return "Liability"
	case "equity":
		return "Equity"
	case "income":
		return "Income"
	case "expense":
		return "Expense"
	case "gain":
		return "Gain"
	case "unrealizedgain":
		return "Unrealized gain"
	default:
		return safe(role)
	}
}

func (m *Model) activityView() []string {
	a := m.Data.Activity
	w := max(20, m.Width-2)
	cur := a.Currency
	if cur == "" {
		cur = m.bookCurrency()
	}

	heading := m.Theme.LinkStyle.Render("Accounts") + " / " + m.Theme.Title.Render(safe(a.Account.Code)+"  "+clip(a.Account.Name, max(10, w-24)))
	rangeLine := m.Theme.MutedStyle.Render(fmt.Sprintf("%s to %s", safe(a.From), safe(a.To)))
	if a.PageSize > 0 && a.Count > a.PageSize {
		totalPages := (a.Count + a.PageSize - 1) / a.PageSize
		rangeLine += m.Theme.MutedStyle.Render(fmt.Sprintf("    Page %d of %d", a.Page, totalPages))
	}
	summary := m.Theme.MutedStyle.Render("Opening ") + m.renderAmount(a.OpeningBalance, cur) + "    " + m.Theme.MutedStyle.Render("Closing ") + m.renderAmount(a.ClosingBalance, cur)

	lines := []string{heading, rangeLine, summary, ""}
	if len(a.Rows) == 0 {
		lines = append(lines, m.Theme.MutedStyle.Render("No activity in this date range."))
		return lines
	}

	if m.Width >= 80 {
		start, end := m.window(len(a.Rows), m.ActivityCursor, len(lines)+3, 1)
		rows := make([][]string, 0, end-start)
		debits := make([]string, 0, end-start)
		credits := make([]string, 0, end-start)
		bals := make([]string, 0, end-start)
		for i := start; i < end; i++ {
			r := a.Rows[i]
			marker := "  "
			if i == m.ActivityCursor {
				marker = "> "
			}
			rows = append(rows, []string{
				marker + safe(r.Date),
				safe(r.Narration),
				formatFigure(r.Debit, cur),
				formatFigure(r.Credit, cur),
				formatFigure(r.RunningBalance, cur),
			})
			debits = append(debits, r.Debit)
			credits = append(credits, r.Credit)
			bals = append(bals, r.RunningBalance)
		}
		balHdr := "BALANCE, " + cur
		dateW := colWidth("DATE", rows, 0, 12)
		drW := colWidth("DEBIT", rows, 2, 10)
		crW := colWidth("CREDIT", rows, 3, 10)
		balW := colWidth(balHdr, rows, 4, 12)
		descBudget := w - dateW - drW - crW - balW - 2
		if descBudget >= 10 {
			for i := range rows {
				rows[i][1] = clip(rows[i][1], descBudget)
			}
			selRow := m.ActivityCursor - start
			tbl := m.newTable(w, m.Theme.LedgerBorder()).
				Headers("DATE", "DESCRIPTION", "DEBIT", "CREDIT", balHdr).
				Rows(rows...).
				StyleFunc(func(row, col int) lipgloss.Style {
					colWidths := [5]int{dateW, 0, drW, crW, balW}
					if row == table.HeaderRow {
						st := m.Theme.TableHeader.Padding(0, 1)
						if colWidths[col] > 0 {
							st = st.Width(colWidths[col])
						}
						if col >= 2 {
							st = st.Align(lipgloss.Right)
						}
						return st
					}
					st := m.Theme.InkStyle.Padding(0, 1)
					if col >= 2 {
						st = st.Align(lipgloss.Right)
						raw := ""
						if row >= 0 && row < len(debits) {
							switch col {
							case 2:
								raw = debits[row]
							case 3:
								raw = credits[row]
							case 4:
								raw = bals[row]
							}
						}
						if isZeroAmount(raw) {
							st = m.Theme.ZeroAmount.Padding(0, 1).Align(lipgloss.Right)
						}
					}
					if row == selRow && !m.NoColor {
						st = m.Theme.SelectedRow.Padding(0, 1)
						if col >= 2 {
							st = st.Align(lipgloss.Right)
						}
					}
					if colWidths[col] > 0 {
						st = st.Width(colWidths[col])
					}
					return st
				})
			lines = append(lines, strings.Split(tbl.Render(), "\n")...)
			return lines
		}
	}

	start, end := m.window(len(a.Rows), m.ActivityCursor, len(lines)+3, 3)
	for i := start; i < end; i++ {
		r := a.Rows[i]
		lines = append(lines,
			m.renderRowSelect(safe(r.Date)+"  "+clip(r.Narration, max(10, m.Width-18)), i == m.ActivityCursor),
			"    Dr "+m.renderAmount(r.Debit, cur)+"  Cr "+m.renderAmount(r.Credit, cur),
			"    Bal "+m.renderAmount(r.RunningBalance, cur),
		)
	}

	return lines
}

// ---------------------------------------------------------------------------
// Place 4: Reports (Profit & Loss | Balance Sheet | Cash Flow | Trial Balance)
// ---------------------------------------------------------------------------

func (m *Model) reportMaxScroll() int {
	if m.Data.Book.Setup == nil {
		return 0
	}
	pinned, scrollable, _ := m.reportBodyParts()
	scrollAvail := max(1, m.bodyAvailable()-len(pinned))
	return max(0, len(scrollable)-scrollAvail)
}

func (m *Model) reportsView() []string {
	pinned, scrollable, _ := m.reportBodyParts()
	scrollAvail := max(1, m.bodyAvailable()-len(pinned))
	visible := sliceWithMore(scrollable, m.ReportScroll, scrollAvail, m.Theme.MutedStyle)
	out := make([]string, 0, len(pinned)+len(visible))
	out = append(out, pinned...)
	out = append(out, visible...)
	return out
}

func (m *Model) reportBodyParts() ([]string, []string, int) {
	w := max(20, m.Width-2)
	report := m.Data.Reports
	cur := m.bookCurrency()

	stmtNames := []string{"PROFIT & LOSS", "BALANCE SHEET", "CASH FLOW", "TRIAL BALANCE"}
	shortStmtNames := []string{"P&L", "Balance", "Cash flow", "Trial bal"}
	stmtParts := make([]string, 0, len(stmtNames))
	for i := range stmtNames {
		name := stmtNames[i]
		if m.Width < 72 {
			name = shortStmtNames[i]
		}
		if i == m.Statement {
			if m.NoColor {
				stmtParts = append(stmtParts, "["+name+"]")
			} else {
				stmtParts = append(stmtParts, m.Theme.SubTabActive.Render(name))
			}
		} else {
			stmtParts = append(stmtParts, m.Theme.SubTabInactive.Render(name))
		}
	}
	stmtBar := strings.Join(stmtParts, "   ")
	if m.Width < 72 {
		stmtBar = strings.Join(stmtParts, " ")
	}

	periodNames := []string{"This year", "This month", "Last month"}
	periodParts := make([]string, 0, len(periodNames)+1)
	for i, name := range periodNames {
		if i == m.ReportPeriod {
			if m.NoColor {
				periodParts = append(periodParts, "["+name+"]")
			} else {
				periodParts = append(periodParts, m.Theme.TabActive.Render(name))
			}
		} else {
			periodParts = append(periodParts, m.Theme.MutedStyle.Render(name))
		}
	}
	if m.ReportPeriod == periodCustom {
		if m.NoColor {
			periodParts = append(periodParts, "[Custom]")
		} else {
			periodParts = append(periodParts, m.Theme.TabActive.Render("Custom"))
		}
	}
	dateLabel := safe(report.AsOf)
	if (m.Statement == stmtProfitAndLoss || m.Statement == stmtCashFlow) && report.PeriodStart != "" && report.AsOf != "" {
		dateLabel = safe(report.PeriodStart) + " to " + safe(report.AsOf)
	} else if dateLabel != "" {
		dateLabel = "As of " + dateLabel
	}
	periodLine := strings.Join(periodParts, "  ")
	pinned := []string{stmtBar}
	if dateLabel != "" {
		if ansi.StringWidth(periodLine)+3+len(dateLabel) <= w {
			periodLine += strings.Repeat(" ", w-ansi.StringWidth(periodLine)-len(dateLabel)) + m.Theme.MutedStyle.Render(dateLabel)
			pinned = append(pinned, periodLine)
		} else {
			pinned = append(pinned, clip(periodLine, w), m.Theme.MutedStyle.Render(clip(dateLabel, w)))
		}
	} else {
		pinned = append(pinned, clip(periodLine, w))
	}

	// Only surface balance / tie-out checks when something is actually wrong (Railway Red).
	switch m.Statement {
	case stmtBalanceSheet:
		if len(report.BalanceSheet.Rows) > 0 && !report.BalanceSheet.Balanced {
			warn := "UNBALANCED  Assets do not equal liabilities plus equity"
			if report.BalanceSheet.Difference != "" {
				warn += "  Difference " + formatMoney(report.BalanceSheet.Difference, cur)
			}
			pinned = append(pinned, m.Theme.ErrorStyle.Render(warn))
		}
	case stmtTrialBalance:
		if len(report.TrialBalance.Rows) > 0 && !report.TrialBalance.Balanced {
			pinned = append(pinned, m.Theme.ErrorStyle.Render("UNBALANCED  Total debits and credits do not match"))
		}
	case stmtCashFlow:
		if m.Data.CashFlow != nil && m.Data.CashFlow.Available && m.Data.CashFlow.Ties != nil && !*m.Data.CashFlow.Ties {
			pinned = append(pinned, m.Theme.ErrorStyle.Render("UNBALANCED  Cash flow does not tie to closing cash"))
		}
	}

	pinned = append(pinned, "")

	var (
		scrollable []string
		selLine    = -1
	)
	switch m.Statement {
	case stmtProfitAndLoss:
		scrollable, selLine = m.renderProfitAndLoss(w, cur)
	case stmtBalanceSheet:
		scrollable, selLine = m.renderBalanceSheet(w, cur)
	case stmtCashFlow:
		scrollable, selLine = m.renderCashFlow(w, cur)
	case stmtTrialBalance:
		scrollable, selLine = m.renderTrialBalance(w, cur)
	}
	return pinned, scrollable, selLine
}

func (m *Model) renderProfitAndLoss(w int, cur string) ([]string, int) {
	pl := m.Data.Reports.ProfitAndLoss
	rows := pl.Rows

	tableRows := make([][]string, 0, len(rows)+3)
	raws := make([]string, 0, len(rows)+3)
	isTotal := make([]bool, 0, len(rows)+3)
	for i, r := range rows {
		marker := "  "
		if i == m.Cursor[areaReports] {
			marker = "> "
		}
		tableRows = append(tableRows, []string{
			marker + safe(r.Code),
			safe(r.Name),
			formatFigure(r.Amount, cur),
		})
		raws = append(raws, r.Amount)
		isTotal = append(isTotal, false)
	}
	tableRows = append(tableRows,
		[]string{"", "Total revenue", formatFigure(pl.Revenue, cur)},
		[]string{"", "Total expenses", formatFigure(pl.Expenses, cur)},
		[]string{"", "NET INCOME", formatFigure(pl.NetIncome, cur)},
	)
	raws = append(raws, pl.Revenue, pl.Expenses, pl.NetIncome)
	isTotal = append(isTotal, true, true, true)

	amtHdr := "AMOUNT, " + cur
	codeW := colWidth("CODE", tableRows, 0, 6)
	amtW := colWidth(amtHdr, tableRows, 2, 12)
	nameBudget := w - codeW - amtW - 2

	if m.Width >= 72 && nameBudget >= 10 {
		for i := range tableRows {
			tableRows[i][1] = clip(tableRows[i][1], nameBudget)
		}
		selRow := -1
		selLine := -1
		if len(rows) > 0 {
			selRow = min(max(0, m.Cursor[areaReports]), len(rows)-1)
			selLine = 2 + selRow
		}
		tbl := m.newTable(w, m.Theme.StatementBorder()).
			Headers("CODE", "ACCOUNT", amtHdr).
			Rows(tableRows...).
			StyleFunc(func(row, col int) lipgloss.Style {
				if row == table.HeaderRow {
					st := m.Theme.TableHeader.Padding(0, 1)
					if col == 0 {
						st = st.Width(codeW)
					} else if col == 2 {
						st = st.Width(amtW).Align(lipgloss.Right)
					}
					return st
				}
				if row >= 0 && row < len(isTotal) && isTotal[row] {
					st := m.Theme.TotalStyle.Padding(0, 1)
					if row < len(isTotal)-1 {
						st = m.Theme.MutedStyle.Padding(0, 1)
					}
					if col == 0 {
						st = st.Width(codeW)
					} else if col == 2 {
						st = st.Width(amtW).Align(lipgloss.Right)
					}
					return st
				}
				st := m.Theme.InkStyle.Padding(0, 1)
				if col == 0 {
					st = st.Width(codeW)
				} else if col == 2 {
					st = st.Width(amtW).Align(lipgloss.Right)
					if row >= 0 && row < len(raws) && isZeroAmount(raws[row]) {
						st = m.Theme.ZeroAmount.Padding(0, 1).Width(amtW).Align(lipgloss.Right)
					}
				}
				if row == selRow && !m.NoColor {
					st = m.Theme.SelectedRow.Padding(0, 1)
					if col == 0 {
						st = st.Width(codeW)
					} else if col == 2 {
						st = st.Width(amtW).Align(lipgloss.Right)
					}
				}
				return st
			})
		return strings.Split(tbl.Render(), "\n"), selLine
	}

	lines := []string{}
	selLine := -1
	for i, r := range rows {
		if i == m.Cursor[areaReports] {
			selLine = len(lines)
		}
		lines = append(lines,
			m.renderRowSelect(safe(r.Code)+"  "+clip(r.Name, max(10, m.Width-12)), i == m.Cursor[areaReports]),
			"    "+m.renderAmount(r.Amount, cur),
		)
	}
	lines = append(lines,
		m.Theme.Hairline(w),
		"Revenue  "+m.renderAmount(pl.Revenue, cur),
		"Expenses  "+m.renderAmount(pl.Expenses, cur),
		m.Theme.TotalStyle.Render("NET INCOME  "+formatMoney(pl.NetIncome, cur)),
		m.Theme.DoubleRule(w),
	)
	return lines, selLine
}

func (m *Model) renderBalanceSheet(w int, cur string) ([]string, int) {
	bs := m.Data.Reports.BalanceSheet
	rows := bs.Rows

	tableRows := make([][]string, 0, len(rows)+4)
	raws := make([]string, 0, len(rows)+4)
	isTotal := make([]bool, 0, len(rows)+4)
	for i, r := range rows {
		marker := "  "
		if i == m.Cursor[areaReports] {
			marker = "> "
		}
		tableRows = append(tableRows, []string{
			marker + safe(r.Code),
			safe(r.Name),
			formatFigure(r.Amount, cur),
		})
		raws = append(raws, r.Amount)
		isTotal = append(isTotal, false)
	}
	tableRows = append(tableRows,
		[]string{"", "Total assets", formatFigure(bs.Assets, cur)},
		[]string{"", "Total liabilities", formatFigure(bs.Liabilities, cur)},
		[]string{"", "Current earnings", formatFigure(bs.CurrentEarnings, cur)},
		[]string{"", "TOTAL EQUITY", formatFigure(bs.Equity, cur)},
	)
	raws = append(raws, bs.Assets, bs.Liabilities, bs.CurrentEarnings, bs.Equity)
	isTotal = append(isTotal, true, true, true, true)

	balHdr := "BALANCE, " + cur
	codeW := colWidth("CODE", tableRows, 0, 6)
	amtW := colWidth(balHdr, tableRows, 2, 12)
	nameBudget := w - codeW - amtW - 2

	if m.Width >= 72 && nameBudget >= 10 {
		for i := range tableRows {
			tableRows[i][1] = clip(tableRows[i][1], nameBudget)
		}
		selRow := -1
		selLine := -1
		if len(rows) > 0 {
			selRow = min(max(0, m.Cursor[areaReports]), len(rows)-1)
			selLine = 2 + selRow
		}
		tbl := m.newTable(w, m.Theme.StatementBorder()).
			Headers("CODE", "ACCOUNT", balHdr).
			Rows(tableRows...).
			StyleFunc(func(row, col int) lipgloss.Style {
				if row == table.HeaderRow {
					st := m.Theme.TableHeader.Padding(0, 1)
					if col == 0 {
						st = st.Width(codeW)
					} else if col == 2 {
						st = st.Width(amtW).Align(lipgloss.Right)
					}
					return st
				}
				if row >= 0 && row < len(isTotal) && isTotal[row] {
					st := m.Theme.TotalStyle.Padding(0, 1)
					if row == len(isTotal)-2 {
						st = m.Theme.MutedStyle.Padding(0, 1)
					}
					if col == 0 {
						st = st.Width(codeW)
					} else if col == 2 {
						st = st.Width(amtW).Align(lipgloss.Right)
					}
					return st
				}
				st := m.Theme.InkStyle.Padding(0, 1)
				if col == 0 {
					st = st.Width(codeW)
				} else if col == 2 {
					st = st.Width(amtW).Align(lipgloss.Right)
					if row >= 0 && row < len(raws) && isZeroAmount(raws[row]) {
						st = m.Theme.ZeroAmount.Padding(0, 1).Width(amtW).Align(lipgloss.Right)
					}
				}
				if row == selRow && !m.NoColor {
					st = m.Theme.SelectedRow.Padding(0, 1)
					if col == 0 {
						st = st.Width(codeW)
					} else if col == 2 {
						st = st.Width(amtW).Align(lipgloss.Right)
					}
				}
				return st
			})
		return strings.Split(tbl.Render(), "\n"), selLine
	}

	lines := []string{}
	selLine := -1
	for i, r := range rows {
		if i == m.Cursor[areaReports] {
			selLine = len(lines)
		}
		lines = append(lines,
			m.renderRowSelect(safe(r.Code)+"  "+clip(r.Name, max(10, m.Width-12)), i == m.Cursor[areaReports]),
			"    "+m.renderAmount(r.Amount, cur),
		)
	}
	lines = append(lines,
		m.Theme.Hairline(w),
		"Assets  "+m.renderAmount(bs.Assets, cur),
		"Liabilities  "+m.renderAmount(bs.Liabilities, cur),
		"Current earnings  "+m.renderAmount(bs.CurrentEarnings, cur),
		m.Theme.TotalStyle.Render("TOTAL EQUITY  "+formatMoney(bs.Equity, cur)),
		m.Theme.DoubleRule(w),
	)
	return lines, selLine
}

func (m *Model) renderCashFlow(w int, cur string) ([]string, int) {
	cf := m.Data.CashFlow
	if cf == nil || !cf.Available {
		reason := "Cash flow statement is not available for this book."
		if cf != nil && cf.Reason != nil && strings.TrimSpace(*cf.Reason) != "" {
			reason = safe(*cf.Reason)
		}
		return []string{m.Theme.MutedStyle.Render(reason)}, -1
	}

	type cfDisplayRow struct {
		section    bool
		subtotal   bool
		grand      bool
		selectable int // index in m.reportRows(), or -1
		label      string
		amount     string
	}
	display := []cfDisplayRow{}
	selIdx := 0
	for _, sec := range cf.Sections {
		display = append(display, cfDisplayRow{section: true, selectable: -1, label: strings.ToUpper(safe(sec.Label))})
		for _, line := range sec.Lines {
			label := safe(line.Label)
			if line.Code != nil && *line.Code != "" {
				label = safe(*line.Code) + "  " + label
			}
			display = append(display, cfDisplayRow{selectable: selIdx, label: label, amount: line.Amount})
			selIdx++
		}
		display = append(display, cfDisplayRow{subtotal: true, selectable: -1, label: "Net " + strings.ToLower(safe(sec.Label)), amount: sec.Total})
	}
	if cf.OpeningCash != nil {
		display = append(display, cfDisplayRow{subtotal: true, selectable: -1, label: "Opening cash", amount: *cf.OpeningCash})
	}
	if cf.NetChange != nil {
		display = append(display, cfDisplayRow{subtotal: true, selectable: -1, label: "Net change in cash", amount: *cf.NetChange})
	}
	if cf.ClosingCash != nil {
		display = append(display, cfDisplayRow{grand: true, selectable: -1, label: "CLOSING CASH", amount: *cf.ClosingCash})
	}

	selectedDisplay := -1
	for i, r := range display {
		if r.selectable >= 0 && r.selectable == m.Cursor[areaReports] {
			selectedDisplay = i
			break
		}
	}

	tableRows := make([][]string, 0, len(display))
	for _, r := range display {
		prefix := "  "
		if r.selectable >= 0 && r.selectable == m.Cursor[areaReports] {
			prefix = "> "
		} else if r.section {
			prefix = ""
		}
		amt := ""
		if !r.section {
			amt = formatFigure(r.amount, cur)
		}
		tableRows = append(tableRows, []string{prefix + r.label, amt})
	}

	amtHdr := "AMOUNT, " + cur
	amtW := colWidth(amtHdr, tableRows, 1, 12)
	labelBudget := w - amtW - 2

	if m.Width >= 72 && labelBudget >= 14 {
		for i := range tableRows {
			tableRows[i][0] = clip(tableRows[i][0], labelBudget)
		}
		selLine := -1
		if selectedDisplay >= 0 {
			selLine = 2 + selectedDisplay
		}
		tbl := m.newTable(w, m.Theme.StatementBorder()).
			Headers("CASH FLOW", amtHdr).
			Rows(tableRows...).
			StyleFunc(func(row, col int) lipgloss.Style {
				if row == table.HeaderRow {
					st := m.Theme.TableHeader.Padding(0, 1)
					if col == 1 {
						st = st.Width(amtW).Align(lipgloss.Right)
					}
					return st
				}
				if row < 0 || row >= len(display) {
					return m.Theme.InkStyle.Padding(0, 1)
				}
				r := display[row]
				if r.section {
					st := m.Theme.SectionLabel.Padding(0, 1)
					if col == 1 {
						st = st.Width(amtW).Align(lipgloss.Right)
					}
					return st
				}
				if r.grand {
					st := m.Theme.TotalStyle.Padding(0, 1)
					if col == 1 {
						st = st.Width(amtW).Align(lipgloss.Right)
					}
					return st
				}
				if r.subtotal {
					st := m.Theme.MutedStyle.Padding(0, 1)
					if col == 1 {
						st = st.Width(amtW).Align(lipgloss.Right)
					}
					return st
				}
				st := m.Theme.InkStyle.Padding(0, 1)
				if col == 1 {
					st = st.Width(amtW).Align(lipgloss.Right)
					if isZeroAmount(r.amount) {
						st = m.Theme.ZeroAmount.Padding(0, 1).Width(amtW).Align(lipgloss.Right)
					}
				}
				if r.selectable >= 0 && r.selectable == m.Cursor[areaReports] && !m.NoColor {
					st = m.Theme.SelectedRow.Padding(0, 1)
					if col == 1 {
						st = st.Width(amtW).Align(lipgloss.Right)
					}
				}
				return st
			})
		return strings.Split(tbl.Render(), "\n"), selLine
	}

	lines := []string{}
	selLine := -1
	for _, r := range display {
		if r.section {
			lines = append(lines, m.Theme.SectionLabel.Render(r.label))
			continue
		}
		if r.grand {
			lines = append(lines, m.Theme.TotalStyle.Render(r.label+"  "+formatMoney(r.amount, cur)), m.Theme.DoubleRule(w))
			continue
		}
		if r.selectable >= 0 {
			if r.selectable == m.Cursor[areaReports] {
				selLine = len(lines)
			}
			lines = append(lines, m.renderRowSelect(clip(r.label, max(10, m.Width-6)), r.selectable == m.Cursor[areaReports]), "    "+m.renderAmount(r.amount, cur))
		} else {
			lines = append(lines, m.Theme.MutedStyle.Render(r.label+"  "+formatMoney(r.amount, cur)))
		}
	}
	return lines, selLine
}

func (m *Model) renderTrialBalance(w int, cur string) ([]string, int) {
	tb := m.Data.Reports.TrialBalance
	rows := tb.Rows

	tableRows := make([][]string, 0, len(rows)+1)
	debits := make([]string, 0, len(rows)+1)
	credits := make([]string, 0, len(rows)+1)
	for i, r := range rows {
		marker := "  "
		if i == m.Cursor[areaReports] {
			marker = "> "
		}
		tableRows = append(tableRows, []string{
			marker + safe(r.Code),
			safe(r.Name),
			formatFigure(r.Debit, cur),
			formatFigure(r.Credit, cur),
		})
		debits = append(debits, r.Debit)
		credits = append(credits, r.Credit)
	}
	totalIdx := len(tableRows)
	tableRows = append(tableRows, []string{
		"",
		"TOTAL",
		formatFigure(tb.Debit, cur),
		formatFigure(tb.Credit, cur),
	})
	debits = append(debits, tb.Debit)
	credits = append(credits, tb.Credit)

	drHdr := "DEBIT, " + cur
	crHdr := "CREDIT, " + cur
	codeW := colWidth("CODE", tableRows, 0, 6)
	drW := colWidth(drHdr, tableRows, 2, 12)
	crW := colWidth(crHdr, tableRows, 3, 12)
	nameBudget := w - codeW - drW - crW - 2

	if m.Width >= 72 && nameBudget >= 10 {
		for i := range tableRows {
			tableRows[i][1] = clip(tableRows[i][1], nameBudget)
		}
		selRow := -1
		selLine := -1
		if len(rows) > 0 {
			selRow = min(max(0, m.Cursor[areaReports]), len(rows)-1)
			selLine = 2 + selRow
		}
		tbl := m.newTable(w, m.Theme.StatementBorder()).
			Headers("CODE", "ACCOUNT", drHdr, crHdr).
			Rows(tableRows...).
			StyleFunc(func(row, col int) lipgloss.Style {
				colWidths := [4]int{codeW, 0, drW, crW}
				if row == table.HeaderRow {
					st := m.Theme.TableHeader.Padding(0, 1)
					if colWidths[col] > 0 {
						st = st.Width(colWidths[col])
					}
					if col >= 2 {
						st = st.Align(lipgloss.Right)
					}
					return st
				}
				if row == totalIdx {
					st := m.Theme.TotalStyle.Padding(0, 1)
					if colWidths[col] > 0 {
						st = st.Width(colWidths[col])
					}
					if col >= 2 {
						st = st.Align(lipgloss.Right)
					}
					return st
				}
				st := m.Theme.InkStyle.Padding(0, 1)
				if col >= 2 {
					st = st.Align(lipgloss.Right)
					raw := ""
					if row >= 0 && row < len(debits) {
						if col == 2 {
							raw = debits[row]
						} else {
							raw = credits[row]
						}
					}
					if isZeroAmount(raw) {
						st = m.Theme.ZeroAmount.Padding(0, 1).Align(lipgloss.Right)
					}
				}
				if row == selRow && !m.NoColor {
					st = m.Theme.SelectedRow.Padding(0, 1)
					if col >= 2 {
						st = st.Align(lipgloss.Right)
					}
				}
				if colWidths[col] > 0 {
					st = st.Width(colWidths[col])
				}
				return st
			})
		return strings.Split(tbl.Render(), "\n"), selLine
	}

	lines := []string{}
	selLine := -1
	for i, r := range rows {
		if i == m.Cursor[areaReports] {
			selLine = len(lines)
		}
		lines = append(lines,
			m.renderRowSelect(safe(r.Code)+"  "+clip(r.Name, max(10, m.Width-12)), i == m.Cursor[areaReports]),
			"    Dr "+m.renderAmount(r.Debit, cur),
			"    Cr "+m.renderAmount(r.Credit, cur),
		)
	}
	lines = append(lines,
		m.Theme.Hairline(w),
		m.Theme.TotalStyle.Render("TOTAL Dr "+formatMoney(tb.Debit, cur)),
		m.Theme.TotalStyle.Render("TOTAL Cr "+formatMoney(tb.Credit, cur)),
		m.Theme.DoubleRule(w),
	)
	return lines, selLine
}

// ---------------------------------------------------------------------------
// Fiscal Periods overlay (reached via p)
// ---------------------------------------------------------------------------

func (m *Model) periodsView() []string {
	w := max(20, m.Width-2)
	lines := []string{m.Theme.Title.Render("FISCAL PERIODS"), ""}

	periods := m.Data.Periods.Periods
	if len(periods) == 0 {
		lines = append(lines, m.Theme.MutedStyle.Render("No fiscal periods configured."))
		return lines
	}

	start, end := m.window(len(periods), m.PeriodCursor, 6, 1)
	if m.Width >= 60 {
		rows := make([][]string, 0, end-start)
		closedFlags := make([]bool, 0, end-start)
		for i := start; i < end; i++ {
			p := periods[i]
			marker := "  "
			if i == m.PeriodCursor {
				marker = "> "
			}
			state := ""
			if strings.EqualFold(p.Status, "closed") {
				state = "Closed"
			}
			rows = append(rows, []string{
				marker + safe(p.Label),
				safe(p.StartsOn) + " to " + safe(p.EndsOn),
				state,
			})
			closedFlags = append(closedFlags, state != "")
		}
		periodW := colWidth("PERIOD", rows, 0, 9)
		stateW := colWidth("", rows, 2, 8)
		rangeBudget := max(10, w-periodW-stateW-2)
		for i := range rows {
			rows[i][1] = clip(rows[i][1], rangeBudget)
		}
		selRow := m.PeriodCursor - start
		tbl := m.newTable(w, m.Theme.LedgerBorder()).
			Headers("PERIOD", "RANGE", "").
			Rows(rows...).
			StyleFunc(func(row, col int) lipgloss.Style {
				if row == table.HeaderRow {
					st := m.Theme.TableHeader.Padding(0, 1)
					if col == 0 {
						st = st.Width(periodW)
					} else if col == 2 {
						st = st.Width(stateW)
					}
					return st
				}
				st := m.Theme.InkStyle.Padding(0, 1)
				if col == 2 && row >= 0 && row < len(closedFlags) && closedFlags[row] {
					st = m.Theme.MutedStyle.Padding(0, 1)
				}
				if row == selRow && !m.NoColor {
					st = m.Theme.SelectedRow.Padding(0, 1)
				}
				if col == 0 {
					st = st.Width(periodW)
				} else if col == 2 {
					st = st.Width(stateW)
				}
				return st
			})
		lines = append(lines, strings.Split(tbl.Render(), "\n")...)
	} else {
		for i := start; i < end; i++ {
			p := periods[i]
			state := ""
			if strings.EqualFold(p.Status, "closed") {
				state = "  Closed"
			}
			lines = append(lines, m.renderRowSelect(pad(p.Label, 8)+" "+safe(p.StartsOn)+" to "+safe(p.EndsOn)+state, i == m.PeriodCursor))
		}
	}
	return lines
}

// ---------------------------------------------------------------------------
// Forms, Picker, Review, Detail & Inspect overlays
// ---------------------------------------------------------------------------

func (m *Model) formContent() []string {
	f := m.Form
	if f == nil {
		return nil
	}
	lines := []string{m.Theme.Title.Render(safe(f.Title))}
	identity := ""
	if f.Kind == "journal" {
		identity = "New unposted draft"
		if f.DraftID != "" {
			identity = fmt.Sprintf("Saved draft (v%d)", f.Version)
		}
	}
	lines = append(lines, m.Theme.MutedStyle.Render(safe(identity)), "")

	for i, field := range f.Fields {
		if i == f.Focus {
			lines = append(lines, m.Theme.FocusStyle.Render("> "+safe(field.Label)))
		} else {
			lines = append(lines, m.Theme.MutedStyle.Render("  "+safe(field.Label)))
		}
		lines = append(lines, "    "+field.Input.View())
	}
	if f.Kind == "setup" {
		lines = append(lines,
			"",
			m.Theme.MutedStyle.Render("Starting chart: 1000 Cash, 3000 Owner capital, 4000 Revenue, 5000 Expense."),
		)
	}
	if f.Kind == "journal" {
		lines = append(lines,
			"",
			m.Theme.MutedStyle.Render("Use exact two-decimal amounts. Ctrl+p selects an account."),
			m.Theme.MutedStyle.Render("Ctrl+s saves draft. Ctrl+Enter or Enter on the last field previews posting."),
		)
	}
	return lines
}

func (m *Model) pickerContent() []string {
	lines := []string{
		m.Theme.Title.Render("SELECT EXACT VALUE"),
		"  " + m.Picker.Search.View(),
		"",
	}
	choices := m.pickerChoices()
	rows := max(1, m.Height-11)
	start := max(0, m.Picker.Cursor-rows+1)
	for i := start; i < min(len(choices), start+rows); i++ {
		choice := choices[i]
		label := choice.Label
		if choice.Disabled {
			label += " (closed)"
		}
		line := clip(label, max(10, m.Width-6))
		if choice.Disabled && i != m.Picker.Cursor {
			lines = append(lines, "  "+m.Theme.MutedStyle.Render(line))
		} else {
			lines = append(lines, m.renderRowSelect(line, i == m.Picker.Cursor))
		}
	}
	if len(choices) == 0 {
		lines = append(lines, m.Theme.MutedStyle.Render("No matches."))
	}
	return lines
}

func humanPlanKind(kind string) string {
	switch kind {
	case "journal.post", "journal_post", "post_journal":
		return "Post journal entry"
	case "journal.reverse", "journal_reverse", "reverse_journal":
		return "Reverse journal entry"
	case "account.create", "account_create", "create_account":
		return "Create account"
	case "account.change", "account_change", "change_account":
		return "Update account"
	case "account.reopen", "account_reopen":
		return "Reopen account"
	case "period.close", "period_close", "close_period":
		return "Close period"
	case "period.reopen", "period_reopen", "reopen_period":
		return "Reopen period"
	default:
		return strings.ReplaceAll(strings.ReplaceAll(safe(kind), ".", " "), "_", " ")
	}
}

func (m *Model) planContent(plan api.PreparedOperation) string {
	cur := m.bookCurrency()
	status := "Valid"
	if !plan.Valid {
		status = "INVALID"
	}
	lines := []string{
		"Review before posting",
		fmt.Sprintf("Status: %s", status),
	}
	for _, problem := range plan.Problems {
		lines = append(lines, m.Theme.ErrorStyle.Render("INVALID  "+safe(problem.Code+": "+problem.Message)))
	}
	for _, journal := range plan.Effects.Journals {
		lines = append(lines, "", safe(journal.Date)+"  "+safe(journal.Narration))
		for _, line := range journal.Lines {
			lines = append(lines, "  "+safe(m.accountLabelByID(line.AccountID)), "    Dr "+formatMoney(line.Debit, cur)+"   Cr "+formatMoney(line.Credit, cur))
		}
	}
	for _, account := range plan.Effects.Accounts {
		state := "Open"
		if account.ClosedOn != nil {
			state = "Closed on " + safe(*account.ClosedOn)
		}
		lines = append(lines, "", safe(account.Code)+"  "+safe(account.Name), state)
	}
	for _, period := range plan.Effects.Periods {
		lines = append(lines, "", safe(period.PeriodID)+"  "+safe(period.Kind)+"  "+safe(period.Reason))
		if period.ClosePackageID != nil {
			lines = append(lines, "Close package "+safe(*period.ClosePackageID))
		}
	}
	lines = append(lines, "", "Nothing has been posted yet.", "Press Enter to post, or Esc to edit.")
	return strings.Join(lines, "\n")
}

func (m *Model) inboxItemContent(item api.InboxItem) string {
	cur := item.Line.Currency
	if cur == "" {
		cur = m.bookCurrency()
	}
	merchant := item.Line.Description
	if item.Line.Counterparty != nil && strings.TrimSpace(*item.Line.Counterparty) != "" {
		merchant = *item.Line.Counterparty
	}
	lines := []string{
		safe(item.Line.Date) + "    " + formatMoney(item.Line.Amount, cur),
		safe(merchant),
	}
	if item.Line.Description != "" && item.Line.Description != merchant {
		lines = append(lines, "Description: "+safe(item.Line.Description))
	}
	if item.Line.Memo != nil && *item.Line.Memo != "" {
		lines = append(lines, "Memo: "+safe(*item.Line.Memo))
	}
	if item.Suggestion != nil {
		lines = append(lines,
			"",
			"SUGGESTION",
			"  Category:   "+safe(m.suggestionLabel(item)),
			fmt.Sprintf("  Confidence: %d%%", item.Suggestion.Confidence),
			"  Reason:     "+safe(item.Suggestion.Reason),
		)
	}
	lines = append(lines, "", "Press Esc to return. On the review list, press a to accept a suggested item.")
	return strings.Join(lines, "\n")
}

func (m *Model) entryContent(e api.JournalEntry) string {
	cur := e.Currency
	if cur == "" {
		cur = m.bookCurrency()
	}
	lines := []string{
		safe(e.Date) + "    " + safe(e.Kind) + "    " + safe(cur),
		safe(e.Narration),
		"",
		"LINES",
	}
	for _, line := range e.Lines {
		lines = append(lines, "  "+safe(line.Account))
		if line.Description != nil && strings.TrimSpace(*line.Description) != "" {
			lines = append(lines, "    "+safe(*line.Description))
		}
		lines = append(lines, "    Dr "+formatMoney(line.Debit, cur)+"   Cr "+formatMoney(line.Credit, cur))
	}
	if e.Correction != nil {
		lines = append(lines, "", "CORRECTION", "  Kind:       "+safe(e.Correction.Kind), "  Original:   "+safe(e.Correction.OriginalJournalID), "  Correction: "+safe(e.Correction.CorrectionJournalID))
	}
	lines = append(lines,
		"",
		"DETAILS",
		"  Journal ID:  "+safe(e.ID),
		"  Recorded:    "+safe(e.RecordedAt),
	)
	return strings.Join(lines, "\n")
}

func (m *Model) sourceContent(source api.SourceRecord) string {
	lines := []string{
		"SOURCE EVENT",
		"  ID:             " + safe(source.Source.ID),
		"  Status:         " + safe(source.Status),
	}
	if source.Source.Description != "" {
		lines = append(lines, "  Description:    "+safe(source.Source.Description))
	}
	if source.Source.EvidenceReference != nil && *source.Source.EvidenceReference != "" {
		lines = append(lines, "  Evidence:       "+safe(*source.Source.EvidenceReference))
	}
	if source.JournalID != "" {
		lines = append(lines, "  Journal ID:     "+safe(source.JournalID))
	}
	lines = append(lines, fmt.Sprintf("  Linked drafts:  %d (page %d)", source.Drafts.Count, source.Drafts.Page))
	if len(source.Drafts.Drafts) > 0 {
		lines = append(lines, "", "LINKED DRAFTS")
		for _, d := range source.Drafts.Drafts {
			lines = append(lines, fmt.Sprintf("  %s  v%d  %s", safe(d.ID), d.Version, safe(d.Status)))
		}
	}
	if len(source.Corrections) > 0 {
		lines = append(lines, "", "CORRECTIONS")
		for _, c := range source.Corrections {
			lines = append(lines, "  "+safe(c.Kind)+"  "+safe(c.CorrectionJournalID))
		}
	}
	lines = append(lines, "", "Press i to inspect raw details, or Esc to return.")
	return strings.Join(lines, "\n")
}

func (m *Model) operationStatusContent(status api.OperationStatus) string {
	lines := []string{
		"OPERATION",
		"  ID:             " + safe(status.OperationID),
		"  Kind:           " + safe(status.Kind),
		"  Disposition:    " + safe(status.Disposition),
	}
	if status.OutcomeSequence != nil && *status.OutcomeSequence != "" {
		lines = append(lines, "  Sequence:       "+safe(*status.OutcomeSequence))
	}
	if status.Problems != nil && len(*status.Problems) > 0 {
		lines = append(lines, "", "PROBLEMS")
		for _, p := range *status.Problems {
			lines = append(lines, "  "+safe(p.Code+": "+p.Message))
		}
	}
	if status.Diagnostics != nil && len(*status.Diagnostics) > 0 {
		lines = append(lines, "", "NOTES")
		for _, d := range *status.Diagnostics {
			lines = append(lines, "  "+safe(d))
		}
	}
	lines = append(lines, "", "Press u to resume the original retained request, i to inspect raw details, or Esc to return.")
	return strings.Join(lines, "\n")
}

func (m *Model) draftContent(draft api.SavedDraft, instruction string) string {
	cur := m.bookCurrency()
	lines := []string{
		"DRAFT",
		"  Date:           " + safe(draft.Data.Date),
		"  Reference:      " + safe(draft.Data.Reference),
		"  Narration:      " + safe(draft.Data.Narration),
		"  Status:         " + safe(draft.Status),
		fmt.Sprintf("  Version:        v%d", draft.Version),
	}
	if draft.Data.Source != nil && draft.Data.Source.ID != "" {
		lines = append(lines, "  Source ID:      "+safe(draft.Data.Source.ID))
	}
	if draft.JournalID != nil && *draft.JournalID != "" {
		lines = append(lines, "  Journal ID:     "+safe(*draft.JournalID))
	}
	if draft.PostingOperationID != nil && *draft.PostingOperationID != "" {
		lines = append(lines, "  Operation ID:   "+safe(*draft.PostingOperationID))
	}
	if len(draft.Data.Lines) > 0 {
		lines = append(lines, "", "LINES")
		for _, line := range draft.Data.Lines {
			lines = append(lines, "  "+safe(m.accountLabelByID(line.AccountID)))
			if line.Description != nil && strings.TrimSpace(*line.Description) != "" {
				lines = append(lines, "    "+safe(*line.Description))
			}
			lines = append(lines, "    Dr "+formatMoney(line.Debit, cur)+"   Cr "+formatMoney(line.Credit, cur))
		}
	}
	if instruction != "" {
		lines = append(lines, "", instruction)
	}
	return strings.Join(lines, "\n")
}

func (m *Model) resumedResultContent(raw json.RawMessage) string {
	var draft api.SavedDraft
	if json.Unmarshal(raw, &draft) == nil && draft.ID != "" && draft.Status != "" {
		return m.draftContent(draft, "Press Esc to return to the refreshed book.")
	}
	var obj map[string]any
	if json.Unmarshal(raw, &obj) == nil && len(obj) > 0 {
		lines := []string{"RESULT"}
		appendKeyValues(&lines, obj, "  ")
		lines = append(lines, "", "Press i to inspect raw details, or Esc to return.")
		return strings.Join(lines, "\n")
	}
	return safe(strings.TrimSpace(string(raw)))
}

func appendKeyValues(lines *[]string, obj map[string]any, indent string) {
	keys := make([]string, 0, len(obj))
	for k := range obj {
		keys = append(keys, k)
	}
	slices.Sort(keys)
	for _, k := range keys {
		v := obj[k]
		if v == nil {
			continue
		}
		switch typed := v.(type) {
		case map[string]any:
			if len(typed) == 0 {
				continue
			}
			*lines = append(*lines, indent+safe(k)+":")
			appendKeyValues(lines, typed, indent+"  ")
		case []any:
			if len(typed) == 0 {
				continue
			}
			*lines = append(*lines, fmt.Sprintf("%s%s: %d item(s)", indent, safe(k), len(typed)))
		default:
			*lines = append(*lines, fmt.Sprintf("%s%s: %s", indent, safe(k), safe(fmt.Sprint(typed))))
		}
	}
}

// inspectContent gathers all engine/audit metadata cleanly behind the explicit i overlay.
func (m *Model) inspectContent() string {
	lines := []string{"CONNECTION"}
	if m.Client != nil {
		lines = append(lines, "  Endpoint:       "+safe(m.Client.Endpoint))
	}
	if name := m.displayBusinessName(); name != "" {
		lines = append(lines, "  Business:       "+safe(name))
	}
	if m.Client != nil && m.Data.Book.Mode != "hosted" && m.Client.BookID != "" {
		lines = append(lines, "  Book ID:        "+safe(m.Client.BookID))
	}
	if m.Client != nil && m.Client.WorkspaceID != "" {
		lines = append(lines, "  Workspace:      "+safe(m.Client.WorkspaceID))
	}
	if m.Data.Book.Mode != "" {
		lines = append(lines, "  Deployment:     "+safe(m.Data.Book.Mode))
	}
	if len(m.Data.Book.Permissions) > 0 {
		lines = append(lines, "  Permissions:    "+safe(strings.Join(m.Data.Book.Permissions, ", ")))
	}
	if m.LastOperationID != "" {
		lines = append(lines, "  Last operation: "+safe(m.LastOperationID))
	}

	if m.Data.Book.Head != nil {
		lines = append(lines,
			"",
			"LEDGER HEAD",
			"  Book revision:  "+safe(m.Data.Book.Head.BookRevision),
			"  Sequence:       "+safe(m.Data.Book.Head.Sequence),
			"  Chain hash:     "+safe(m.Data.Book.Head.ChainHash),
		)
	}
	if m.Data.Accounts.ConfigurationRevision != "" {
		lines = append(lines, "  Config rev:     "+safe(m.Data.Accounts.ConfigurationRevision))
	}

	if m.Data.Reports.AsOf != "" || m.Data.Reports.PopulationHash != "" {
		lines = append(lines,
			"",
			"REPORT SCOPE",
			"  As of:          "+safe(m.Data.Reports.AsOf),
			"  Period start:   "+safe(m.Data.Reports.PeriodStart),
			"  Basis:          "+safe(string(m.Data.Reports.Basis)),
			"  Book revision:  "+safe(m.Data.Reports.BookRevision),
			"  Population:     "+safe(m.Data.Reports.PopulationHash),
			"  Posting seq:    "+safe(m.Data.Reports.PostingSequence),
			"  Compiler:       "+safe(m.Data.Reports.CompilerVersion),
		)
	}

	if m.DetailEntry != nil {
		e := m.DetailEntry
		lines = append(lines,
			"",
			"SELECTED JOURNAL",
			"  Journal ID:     "+safe(e.ID),
			"  Recorded:       "+safe(e.RecordedAt),
			"  Posted rev:     "+safe(e.BookRevision),
			"  Viewed rev:     "+safe(e.ViewedAtRevision),
			"  Sequence:       "+safe(e.PostingSequence),
		)
	}

	if m.Area == areaAccounts && m.Data.Activity != nil {
		a := m.Data.Activity
		lines = append(lines,
			"",
			"ACCOUNT ACTIVITY SCOPE",
			"  Account ID:     "+safe(a.Account.ID),
			"  Revision:       "+safe(a.Revision),
			"  Population:     "+safe(a.PopulationHash),
		)
	} else if m.Area == areaAccounts {
		if a := m.selectedAccount(); a != nil {
			lines = append(lines,
				"",
				"SELECTED ACCOUNT",
				"  Account ID:     "+safe(a.ID),
				"  Code:           "+safe(a.Code),
				"  Name:           "+safe(a.Name),
				"  Role:           "+safe(a.Role),
				"  Opened on:      "+safe(a.OpenedOn),
			)
			if a.ParentID != nil {
				lines = append(lines, "  Parent ID:      "+safe(*a.ParentID))
			}
			if a.ClosedOn != nil {
				lines = append(lines, "  Closed on:      "+safe(*a.ClosedOn))
			}
		}
	}

	if m.Mode == "periods" && len(m.Data.Periods.Periods) > 0 {
		idx := min(max(0, m.PeriodCursor), len(m.Data.Periods.Periods)-1)
		p := m.Data.Periods.Periods[idx]
		lines = append(lines,
			"",
			"SELECTED PERIOD",
			"  Period ID:      "+safe(p.ID),
			"  Status:         "+safe(p.Status),
		)
		if p.ClosePackageID != nil {
			lines = append(lines, "  Close package:  "+safe(*p.ClosePackageID))
		}
		if p.ReportPopulationHash != nil {
			lines = append(lines, "  Population:     "+safe(*p.ReportPopulationHash))
		}
		if p.ClosingRevision != nil {
			lines = append(lines, "  Closing rev:    "+safe(*p.ClosingRevision))
		}
		for _, h := range m.Data.Periods.History {
			if h.PeriodID == p.ID {
				lines = append(lines, "  History:        "+safe(h.Kind+"  "+h.Reason+"  rev "+h.BookRevision))
			}
		}
	}

	if m.LastDetailRaw != "" {
		lines = append(lines, "", "RAW DETAILS", m.LastDetailRaw)
	}

	return strings.Join(lines, "\n")
}
