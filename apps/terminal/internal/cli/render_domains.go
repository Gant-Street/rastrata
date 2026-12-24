package cli

import (
	"encoding/json"
	"fmt"
	"strings"

	"github.com/Gant-Street/rastrata/apps/terminal/internal/api"
)

// ---- journal & drafts -----------------------------------------------------------------------

func renderJournalListText(t ledgerTheme, data json.RawMessage) (string, bool) {
	var page api.JournalPage
	if err := json.Unmarshal(data, &page); err != nil || page.Entries == nil {
		return "", false
	}
	var b strings.Builder
	b.WriteString(t.title.Render("JOURNAL") + "  " + t.muted.Render(fmt.Sprintf("%d entries", page.Count)) + "\n")
	if len(page.Entries) == 0 {
		b.WriteString(t.topRule() + "\n" + t.muted.Render("No posted journal entries."))
		return b.String(), true
	}
	headers := []string{"DATE", "ID", "DESCRIPTION", "AMOUNT", "STATUS"}
	rightCols := map[int]bool{3: true}
	rows := make([][]string, 0, len(page.Entries))
	for _, e := range page.Entries {
		desc := e.Reference
		if e.Description != nil && *e.Description != "" {
			desc = *e.Description
		}
		rows = append(rows, []string{
			cleanText(e.Date),
			cleanText(e.ID),
			shadowClip(desc, 34),
			formatMoney(e.Amount),
			cleanText(e.Status),
		})
	}
	b.WriteString(t.renderTable(headers, rows, rightCols, nil))
	if page.Count > len(page.Entries) {
		b.WriteString("\n" + t.muted.Render(fmt.Sprintf("Page %d  showing %d of %d", page.Page, len(page.Entries), page.Count)))
	}
	return b.String(), true
}

func renderJournalDetailText(t ledgerTheme, data json.RawMessage) (string, bool) {
	var entry api.JournalEntry
	if err := json.Unmarshal(data, &entry); err != nil || entry.ID == "" {
		return "", false
	}
	pairs := [][2]string{
		{"Date", cleanText(entry.Date)},
		{"Kind", cleanText(entry.Kind)},
		{"Narration", cleanText(entry.Narration)},
		{"Currency", cleanText(entry.Currency)},
	}
	if entry.Workpaper != nil && *entry.Workpaper != "" {
		pairs = append(pairs, [2]string{"Workpaper", cleanText(*entry.Workpaper)})
	}
	var b strings.Builder
	b.WriteString(t.renderKV("JOURNAL ENTRY", cleanText(entry.ID), t.topRule(), pairs))
	if len(entry.Lines) > 0 {
		descriptions := make([]*string, 0, len(entry.Lines))
		for _, line := range entry.Lines {
			descriptions = append(descriptions, line.Description)
		}
		described := anyLineDescription(descriptions)
		rows := make([][]string, 0, len(entry.Lines))
		for _, line := range entry.Lines {
			acct := cleanText(line.Account)
			if acct == "" {
				acct = cleanText(line.AccountID)
			}
			row := []string{shadowClip(acct, 42), formatMoney(line.Debit), formatMoney(line.Credit)}
			if described {
				row = append(row, lineDescriptionCell(line.Description))
			}
			rows = append(rows, row)
		}
		headers := []string{"ACCOUNT", "DEBIT", "CREDIT"}
		if described {
			headers = append(headers, "DESCRIPTION")
		}
		b.WriteString("\n\n" + t.renderTable(headers, rows, map[int]bool{1: true, 2: true}, nil))
	}
	return b.String(), true
}

// anyLineDescription says whether a line was given a description of its own. Its column is shown only then: a
// line without one reads as the entry's narration.
func anyLineDescription(descriptions []*string) bool {
	for _, said := range descriptions {
		if said != nil && strings.TrimSpace(*said) != "" {
			return true
		}
	}
	return false
}

// lineDescriptionCell is a line's own description, clipped to a table cell, or blank.
func lineDescriptionCell(said *string) string {
	if said == nil {
		return ""
	}
	return shadowClip(cleanText(*said), 48)
}

func renderDraftsListText(t ledgerTheme, data json.RawMessage) (string, bool) {
	var page api.DraftPage
	if err := json.Unmarshal(data, &page); err != nil || page.Drafts == nil {
		return "", false
	}
	var b strings.Builder
	b.WriteString(t.title.Render("DRAFTS") + "  " + t.muted.Render(fmt.Sprintf("%d", page.Count)) + "\n")
	if len(page.Drafts) == 0 {
		b.WriteString(t.topRule() + "\n" + t.muted.Render("No drafts waiting."))
		return b.String(), true
	}
	headers := []string{"DATE", "ID", "NARRATION", "LINES", "STATUS"}
	rightCols := map[int]bool{3: true}
	attention := map[int]bool{}
	rows := make([][]string, 0, len(page.Drafts))
	for i, d := range page.Drafts {
		status := cleanText(d.Status)
		if status == "rejected" || status == "posting" {
			attention[i] = true
			status = "■ " + status
		}
		rows = append(rows, []string{
			cleanText(d.Data.Date),
			cleanText(d.ID),
			shadowClip(d.Data.Narration, 36),
			fmt.Sprintf("%d", len(d.Data.Lines)),
			status,
		})
	}
	b.WriteString(t.renderTable(headers, rows, rightCols, attention))
	if page.Count > len(page.Drafts) {
		b.WriteString("\n" + t.muted.Render(fmt.Sprintf("Page %d  showing %d of %d", page.Page, len(page.Drafts), page.Count)))
	}
	return b.String(), true
}

func renderDraftDetailText(t ledgerTheme, data json.RawMessage) (string, bool) {
	var draft api.SavedDraft
	if err := json.Unmarshal(data, &draft); err != nil || draft.ID == "" {
		return "", false
	}
	pairs := [][2]string{
		{"Date", cleanText(draft.Data.Date)},
		{"Status", cleanText(draft.Status)},
		{"Version", fmt.Sprintf("%d", draft.Version)},
		{"Reference", cleanText(draft.Data.Reference)},
		{"Narration", cleanText(draft.Data.Narration)},
	}
	if draft.Data.Attachments != nil && len(*draft.Data.Attachments) > 0 {
		names := make([]string, 0, len(*draft.Data.Attachments))
		for _, file := range *draft.Data.Attachments {
			name := file.Sha256
			if file.Filename != nil && *file.Filename != "" {
				name = *file.Filename
			}
			names = append(names, cleanText(name)+" ("+cleanText(file.Kind)+")")
		}
		pairs = append(pairs, [2]string{"Files", strings.Join(names, ", ")})
	}
	var b strings.Builder
	b.WriteString(t.renderKV("DRAFT", cleanText(draft.ID), t.topRule(), pairs))
	if len(draft.Data.Lines) > 0 {
		descriptions := make([]*string, 0, len(draft.Data.Lines))
		for _, line := range draft.Data.Lines {
			descriptions = append(descriptions, line.Description)
		}
		described := anyLineDescription(descriptions)
		rows := make([][]string, 0, len(draft.Data.Lines))
		for _, line := range draft.Data.Lines {
			row := []string{cleanText(line.AccountID), formatMoney(line.Debit), formatMoney(line.Credit)}
			if described {
				row = append(row, lineDescriptionCell(line.Description))
			}
			rows = append(rows, row)
		}
		headers := []string{"ACCOUNT", "DEBIT", "CREDIT"}
		if described {
			headers = append(headers, "DESCRIPTION")
		}
		b.WriteString("\n\n" + t.renderTable(headers, rows, map[int]bool{1: true, 2: true}, nil))
	}
	return b.String(), true
}

// ---- periods --------------------------------------------------------------------------------

func renderPeriodsListText(t ledgerTheme, data json.RawMessage) (string, bool) {
	var list api.PeriodList
	if err := json.Unmarshal(data, &list); err != nil || list.Periods == nil {
		return "", false
	}
	var b strings.Builder
	b.WriteString(t.title.Render("PERIODS") + "  " + t.muted.Render(fmt.Sprintf("%d periods", len(list.Periods))) + "\n")
	if len(list.Periods) == 0 {
		b.WriteString(t.topRule() + "\n" + t.muted.Render("No accounting periods configured."))
		return b.String(), true
	}
	headers := []string{"ID", "PERIOD", "STARTS", "ENDS", "STATUS"}
	attention := map[int]bool{}
	rows := make([][]string, 0, len(list.Periods))
	for i, p := range list.Periods {
		status := cleanText(p.Status)
		if p.CloseSuperseded {
			attention[i] = true
			status = "■ superseded"
		}
		rows = append(rows, []string{
			cleanText(p.ID),
			cleanText(p.Label),
			cleanText(p.StartsOn),
			cleanText(p.EndsOn),
			status,
		})
	}
	b.WriteString(t.renderTable(headers, rows, nil, attention))
	return b.String(), true
}

// ---- payees ---------------------------------------------------------------------------------

func renderPayeesListText(t ledgerTheme, data json.RawMessage) (string, bool) {
	var list api.PayeeList
	if err := json.Unmarshal(data, &list); err != nil || list.Payees == nil {
		return "", false
	}
	var b strings.Builder
	b.WriteString(t.title.Render("PAYEES") + "  " + t.muted.Render(fmt.Sprintf("%d", list.Count)) + "\n")
	if len(list.Payees) == 0 {
		b.WriteString(t.topRule() + "\n" + t.muted.Render("No payees yet."))
		return b.String(), true
	}
	headers := []string{"ID", "PAYEE", "WORDS", "CATEGORY"}
	rows := make([][]string, 0, len(list.Payees))
	for _, p := range list.Payees {
		name := cleanText(p.Name)
		if p.Retired {
			name += " (retired)"
		}
		rows = append(rows, []string{
			cleanText(p.ID),
			shadowClip(name, 26),
			shadowClip(strings.Join(p.Words, "; "), 28),
			optStr(p.CategoryAccountID, "-"),
		})
	}
	b.WriteString(t.renderTable(headers, rows, nil, nil))
	if list.Count > len(list.Payees) {
		b.WriteString("\n" + t.muted.Render(fmt.Sprintf("Page %d  showing %d of %d", list.Page, len(list.Payees), list.Count)))
	}
	return b.String(), true
}

func renderPayeesTotalsText(t ledgerTheme, data json.RawMessage) (string, bool) {
	var totals api.PayeeTotals
	if err := json.Unmarshal(data, &totals); err != nil || totals.Rows == nil {
		return "", false
	}
	var b strings.Builder
	b.WriteString(t.title.Render("MONEY BY PAYEE") + "  " + t.muted.Render(statementSubtitle(totals.From, totals.To, string(totals.Basis), totals.Currency)) + "\n")
	if len(totals.Rows) == 0 {
		b.WriteString(t.topRule() + "\n" + t.muted.Render("No payee activity in this period."))
		return b.String(), true
	}
	headers := []string{"PAYEE", "SPENT", "RECEIVED", "NET", "TXNS"}
	rightCols := map[int]bool{1: true, 2: true, 3: true, 4: true}
	rows := make([][]string, 0, len(totals.Rows)+1)
	for _, r := range totals.Rows {
		rows = append(rows, []string{
			shadowClip(r.Name, 32),
			formatMoney(r.Spent),
			formatMoney(r.Received),
			formatMoney(r.Net),
			fmt.Sprintf("%d", r.Transactions),
		})
	}
	boldRows := map[int]bool{len(rows): true}
	rows = append(rows, []string{"Total", formatMoney(totals.Totals.Spent), formatMoney(totals.Totals.Received), "", fmt.Sprintf("%d", totals.Totals.Transactions)})
	b.WriteString(t.renderStatementTable(headers, rows, rightCols, boldRows))
	return b.String(), true
}

func renderPayeeDetailText(t ledgerTheme, data json.RawMessage) (string, bool) {
	var detail api.PayeeDetail
	if err := json.Unmarshal(data, &detail); err != nil || detail.Transactions == nil {
		return "", false
	}
	title := "PAYEE"
	if detail.Payee != nil && detail.Payee.Name != "" {
		title = cleanText(detail.Payee.Name)
	} else if detail.Subject.Text != nil && *detail.Subject.Text != "" {
		title = cleanText(*detail.Subject.Text)
	}
	pairs := [][2]string{
		{"Range", cleanText(detail.From + " to " + detail.To)},
		{"Spent", formatMoney(detail.Totals.Spent) + " " + detail.Currency},
		{"Received", formatMoney(detail.Totals.Received) + " " + detail.Currency},
		{"Transactions", fmt.Sprintf("%d", detail.Count)},
	}
	var b strings.Builder
	b.WriteString(t.renderKV(title, "", t.topRule(), pairs))
	if len(detail.Transactions) > 0 {
		rows := make([][]string, 0, len(detail.Transactions))
		for _, tx := range detail.Transactions {
			rows = append(rows, []string{
				cleanText(tx.Date),
				shadowClip(tx.Narration, 34),
				formatMoney(tx.Spent),
				formatMoney(tx.Received),
			})
		}
		b.WriteString("\n\n" + t.renderTable([]string{"DATE", "NARRATION", "SPENT", "RECEIVED"}, rows, map[int]bool{2: true, 3: true}, nil))
	}
	return b.String(), true
}

// ---- rules ----------------------------------------------------------------------------------

func renderRulesListText(t ledgerTheme, data json.RawMessage) (string, bool) {
	var list api.RuleList
	if err := json.Unmarshal(data, &list); err != nil || list.Rules == nil {
		return "", false
	}
	var b strings.Builder
	b.WriteString(t.title.Render("RULES") + "  " + t.muted.Render(fmt.Sprintf("%d enabled of %d", list.Enabled, list.Count)) + "\n")
	if len(list.Rules) == 0 {
		b.WriteString(t.topRule() + "\n" + t.muted.Render("No rules configured yet."))
		return b.String(), true
	}
	headers := []string{"#", "ID", "NAME", "ACTION", "STATE"}
	var rightCols map[int]bool
	rows := make([][]string, 0, len(list.Rules))
	for _, r := range list.Rules {
		action := cleanText(r.Action.Kind)
		if r.Action.AccountID != nil && *r.Action.AccountID != "" {
			action += " -> " + cleanText(*r.Action.AccountID)
		}
		state := "enabled"
		if r.Status == "deleted" {
			state = "deleted"
		} else if !r.Enabled {
			state = "disabled"
		}
		rows = append(rows, []string{
			fmt.Sprintf("%d", r.Priority),
			cleanText(r.ID),
			shadowClip(r.Name, 24),
			shadowClip(action, 22),
			state,
		})
	}
	b.WriteString(t.renderTable(headers, rows, rightCols, nil))
	return b.String(), true
}

func renderRuleDetailText(t ledgerTheme, data json.RawMessage) (string, bool) {
	var detail api.RuleDetail
	if err := json.Unmarshal(data, &detail); err != nil || detail.Rule.ID == "" {
		return "", false
	}
	r := detail.Rule
	state := "Enabled"
	if r.Status == "deleted" {
		state = "Deleted"
	} else if !r.Enabled {
		state = "Disabled"
	}
	action := cleanText(r.Action.Kind)
	if r.Action.AccountID != nil && *r.Action.AccountID != "" {
		action += " -> " + cleanText(*r.Action.AccountID)
	}
	pairs := [][2]string{
		{"ID", cleanText(r.ID)},
		{"Priority", fmt.Sprintf("%d", r.Priority)},
		{"State", state},
		{"Match", cleanText(r.Match)},
		{"Action", action},
		{"Revision", fmt.Sprintf("%d", r.Revision)},
	}
	if r.Note != nil && *r.Note != "" {
		pairs = append(pairs, [2]string{"Note", cleanText(*r.Note)})
	}
	return t.renderKV(cleanText(r.Name), "rule", t.topRule(), pairs), true
}

func formatRuleConditionsSummary(conditions []api.RuleCondition) string {
	if len(conditions) == 0 {
		return ""
	}
	parts := make([]string, 0, len(conditions))
	for _, c := range conditions {
		val := ""
		if c.Value != nil {
			val = *c.Value
		} else if c.Min != nil || c.Max != nil {
			val = optStr(c.Min, "") + ".." + optStr(c.Max, "")
		}
		prefix := ""
		if c.Negate != nil && *c.Negate {
			prefix = "not "
		}
		parts = append(parts, strings.TrimSpace(fmt.Sprintf("%s %s%s %q", cleanText(c.Field), prefix, cleanText(c.Operator), cleanText(val))))
	}
	return strings.Join(parts, "; ")
}

func renderRuleRecordText(t ledgerTheme, verb string, data json.RawMessage) (string, bool) {
	var r api.RuleRecord
	if err := json.Unmarshal(data, &r); err != nil || r.ID == "" {
		return "", false
	}
	state := "Enabled"
	if r.Status == "deleted" {
		state = "Deleted"
	} else if !r.Enabled {
		state = "Disabled"
	}
	action := cleanText(r.Action.Kind)
	if r.Action.AccountID != nil && *r.Action.AccountID != "" {
		action += " -> " + cleanText(*r.Action.AccountID)
	}
	pairs := [][2]string{
		{"ID", cleanText(r.ID)},
		{"Priority", fmt.Sprintf("%d", r.Priority)},
		{"State", state},
		{"Action", action},
	}
	if conds := formatRuleConditionsSummary(r.Conditions); conds != "" {
		pairs = append(pairs, [2]string{"When", conds})
	}
	if r.Note != nil && *r.Note != "" {
		pairs = append(pairs, [2]string{"Note", cleanText(*r.Note)})
	}
	subtitle := "rule"
	switch verb {
	case "create":
		subtitle = "created"
	case "update":
		subtitle = "updated"
	case "enable":
		subtitle = "enabled"
	case "disable":
		subtitle = "disabled"
	case "delete":
		subtitle = "deleted"
	case "move":
		subtitle = "reordered"
	}
	return t.renderKV(cleanText(r.Name), subtitle, t.topRule(), pairs), true
}

func renderRuleTestText(t ledgerTheme, data json.RawMessage) (string, bool) {
	var res api.RuleTestResult
	if err := json.Unmarshal(data, &res); err != nil || (res.From == "" && res.To == "" && res.Inbox.Considered == 0 && res.History.Considered == 0) {
		return "", false
	}
	rule := t.topRule()
	if res.Agreement.Differed > 0 || len(res.Problems) > 0 {
		rule = t.attentionRule()
	}
	agreeSummary := fmt.Sprintf("%d agreed, %d differed", res.Agreement.Agreed, res.Agreement.Differed)
	if res.Agreement.NotComparable > 0 {
		agreeSummary += fmt.Sprintf(", %d not comparable", res.Agreement.NotComparable)
	}
	pairs := [][2]string{
		{"Window", fmt.Sprintf("%s to %s (%d days)", cleanText(res.From), cleanText(res.To), res.Days)},
		{"Open inbox", fmt.Sprintf("%d matched of %d (%d apply)", res.Inbox.Matched, res.Inbox.Considered, res.Inbox.Applies)},
		{"History", fmt.Sprintf("%d matched of %d (%d apply)", res.History.Matched, res.History.Considered, res.History.Applies)},
		{"Agreement", agreeSummary},
	}
	var b strings.Builder
	b.WriteString(t.renderKV("RULE TEST", "", rule, pairs))
	for _, p := range res.Problems {
		b.WriteString("\n" + t.attentionCell(cleanText(p.Message)))
	}
	samples := res.History.Samples
	if len(res.Inbox.Samples) > 0 {
		samples = res.Inbox.Samples
	}
	if len(samples) > 0 {
		limit := min(8, len(samples))
		rows := make([][]string, 0, limit)
		for _, s := range samples[:limit] {
			booked := cleanText(optStr(s.BookedTo, "-"))
			if s.Agrees != nil && !*s.Agrees {
				booked = "■ " + booked
			}
			rows = append(rows, []string{
				cleanText(s.Date),
				shadowClip(s.Description, 34),
				formatMoney(s.Amount),
				shadowClip(booked, 22),
			})
		}
		b.WriteString("\n\n" + t.renderTable([]string{"DATE", "DESCRIPTION", "AMOUNT", "BOOKED TO"}, rows, map[int]bool{2: true}, nil))
	}
	return b.String(), true
}

func renderRuleSuggestText(t ledgerTheme, data json.RawMessage) (string, bool) {
	var sug api.RuleSuggestion
	if err := json.Unmarshal(data, &sug); err != nil || sug.Rule == nil {
		return "", false
	}
	r := sug.Rule
	action := cleanText(r.Action.Kind)
	if r.Action.AccountID != nil && *r.Action.AccountID != "" {
		action += " -> " + cleanText(*r.Action.AccountID)
	}
	pairs := [][2]string{
		{"Name", cleanText(r.Name)},
		{"Action", action},
	}
	if r.Conditions != nil {
		if conds := formatRuleConditionsSummary(*r.Conditions); conds != "" {
			pairs = append(pairs, [2]string{"When", conds})
		}
	}
	var b strings.Builder
	b.WriteString(t.renderKV("SUGGESTED RULE", "", t.topRule(), pairs))
	for _, note := range sug.Notes {
		if strings.TrimSpace(note) != "" {
			b.WriteString("\n" + t.muted.Render(cleanText(note)))
		}
	}
	return b.String(), true
}

// ---- activity -------------------------------------------------------------------------------

func renderActivityText(t ledgerTheme, data json.RawMessage) (string, bool) {
	var act api.AccountActivity
	if err := json.Unmarshal(data, &act); err != nil || act.Account.ID == "" {
		return "", false
	}
	var b strings.Builder
	heading := strings.TrimSpace(cleanText(act.Account.Code) + "  " + cleanText(act.Account.Name))
	meta := fmt.Sprintf("%s to %s  %s basis  %s", cleanText(act.From), cleanText(act.To), cleanText(string(act.Basis)), cleanText(act.Currency))
	b.WriteString(t.title.Render(heading) + "  " + t.muted.Render(meta) + "\n")
	b.WriteString(t.muted.Render(fmt.Sprintf("Opening %s   Closing %s   Net change %s", formatMoney(act.OpeningBalance), formatMoney(act.ClosingBalance), formatMoney(act.NetChange))) + "\n")
	if len(act.Rows) == 0 {
		b.WriteString(t.topRule() + "\n" + t.muted.Render("No posted entries in this date range."))
		return b.String(), true
	}
	// The other side of each line and its reconcile status are shown when the service says them: an older
	// service has neither, and an account that is not an asset or a liability, or was never reconciled, has no
	// status.
	withAccount, withStatus := false, false
	for _, row := range act.Rows {
		withAccount = withAccount || row.OtherAccountCount != nil
		withStatus = withStatus || row.ReconcileStatus != nil
	}
	narrMax := 36
	if t.width <= 84 {
		narrMax = 26
	}
	accountMax := 0
	// A terminal too narrow for the status's words says C or R under CLR, as an accounting report's reconcile
	// column does, so the narration and the account keep their room.
	letters := false
	if withAccount || withStatus {
		room := t.width - 46 // what the date, the three amounts and the gaps between them leave
		if withStatus {
			if room-12 >= 40 {
				room -= 12
			} else {
				room -= 5
				letters = true
			}
		}
		if withAccount {
			// Each column takes what its longest text needs; when the two do not fit, the account gets at least
			// two fifths of the room and the narration the rest.
			room -= 2
			needN, needA := len("NARRATION"), len("ACCOUNT")
			for _, row := range act.Rows {
				needN = max(needN, len([]rune(shadowPlain(row.Narration))))
				needA = max(needA, len([]rune(activityOtherSide(row))))
			}
			needN = min(needN, 36)
			accountMax = min(needA, max(room*2/5, room-needN))
			room -= accountMax
		}
		narrMax = min(36, max(12, room))
	}
	headers := []string{"DATE", "NARRATION"}
	if withAccount {
		headers = append(headers, "ACCOUNT")
	}
	if withStatus {
		if letters {
			headers = append(headers, "CLR")
		} else {
			headers = append(headers, "STATUS")
		}
	}
	headers = append(headers, "DEBIT", "CREDIT", "BALANCE")
	rightCols := map[int]bool{len(headers) - 3: true, len(headers) - 2: true, len(headers) - 1: true}
	rows := make([][]string, 0, len(act.Rows))
	for _, row := range act.Rows {
		dr := formatMoney(row.Debit)
		if row.Debit == "0.00" || row.Debit == "" {
			dr = ""
		}
		cr := formatMoney(row.Credit)
		if row.Credit == "0.00" || row.Credit == "" {
			cr = ""
		}
		cells := []string{cleanText(row.Date), shadowClip(row.Narration, narrMax)}
		if withAccount {
			cells = append(cells, shadowClip(activityOtherSide(row), accountMax))
		}
		if withStatus {
			status := activityStatus(row)
			if letters && status != "" {
				status = status[:1]
			}
			cells = append(cells, status)
		}
		rows = append(rows, append(cells, dr, cr, formatMoney(row.RunningBalance)))
	}
	b.WriteString(t.renderTable(headers, rows, rightCols, nil))
	if act.Count > len(act.Rows) {
		b.WriteString("\n" + t.muted.Render(fmt.Sprintf("Page %d  showing %d of %d entries", act.Page, len(act.Rows), act.Count)))
	}
	return b.String(), true
}

// activityOtherSide names the other side of a line: its one other account, Split for several, nothing for none.
func activityOtherSide(row api.ActivityRow) string {
	if row.OtherAccount != nil {
		return strings.TrimSpace(row.OtherAccount.Code + " " + row.OtherAccount.Name)
	}
	if row.OtherAccountCount != nil && *row.OtherAccountCount > 1 {
		return "Split"
	}
	return ""
}

// activityStatus says a line's status in Reconcile's words; a line on no statement says nothing.
func activityStatus(row api.ActivityRow) string {
	if row.ReconcileStatus == nil {
		return ""
	}
	switch *row.ReconcileStatus {
	case "cleared":
		return "Cleared"
	case "reconciled":
		return "Reconciled"
	}
	return ""
}

// ---- reconcile ------------------------------------------------------------------------------

func renderReconcileStatusText(t ledgerTheme, data json.RawMessage) (string, bool) {
	var st api.ReconcileStatus
	if err := json.Unmarshal(data, &st); err != nil || st.Accounts == nil {
		return "", false
	}
	var b strings.Builder
	b.WriteString(t.title.Render("RECONCILIATION STATUS") + "  " + t.muted.Render(fmt.Sprintf("%d accounts", len(st.Accounts))) + "\n")
	if len(st.Accounts) == 0 {
		b.WriteString(t.topRule() + "\n" + t.muted.Render("No reconcilable accounts."))
		return b.String(), true
	}
	acctMax := 26
	lastHdr := "LAST RECONCILED"
	if t.width <= 86 {
		acctMax = 21
		lastHdr = "RECONCILED"
	}
	headers := []string{"ACCOUNT", lastHdr, "UNCLEARED", "BOOK BALANCE", "STATE"}
	rightCols := map[int]bool{2: true, 3: true}
	attention := map[int]bool{}
	rows := make([][]string, 0, len(st.Accounts))
	for i, acc := range st.Accounts {
		state := "current"
		if acc.OpenReconciliationID != nil && *acc.OpenReconciliationID != "" {
			attention[i] = true
			state = "■ draft " + cleanText(*acc.OpenReconciliationID)
		} else if acc.UnclearedCount > 0 {
			state = fmt.Sprintf("%d uncleared", acc.UnclearedCount)
		}
		rows = append(rows, []string{
			shadowClip(strings.TrimSpace(acc.Account.Code+" "+acc.Account.Name), acctMax),
			optStr(acc.LastReconciledDate, "never"),
			fmt.Sprintf("%d", acc.UnclearedCount),
			formatMoney(acc.BookBalance),
			state,
		})
	}
	b.WriteString(t.renderTable(headers, rows, rightCols, attention))
	return b.String(), true
}

func renderReconcileListText(t ledgerTheme, data json.RawMessage) (string, bool) {
	var list api.ReconcileList
	if err := json.Unmarshal(data, &list); err != nil || list.Items == nil {
		return "", false
	}
	var b strings.Builder
	b.WriteString(t.title.Render("RECONCILIATIONS") + "  " + t.muted.Render(fmt.Sprintf("%d", list.Count)) + "\n")
	if len(list.Items) == 0 {
		b.WriteString(t.topRule() + "\n" + t.muted.Render("No reconciliations yet."))
		return b.String(), true
	}
	headers := []string{"ID", "ACCOUNT", "STATEMENT DATE", "BALANCE", "STATE"}
	rightCols := map[int]bool{3: true}
	attention := map[int]bool{}
	rows := make([][]string, 0, len(list.Items))
	for i, item := range list.Items {
		status := cleanText(item.Status)
		if status == "draft" {
			attention[i] = true
			status = "■ draft"
		}
		rows = append(rows, []string{
			cleanText(item.ID),
			shadowClip(strings.TrimSpace(item.Account.Code+" "+item.Account.Name), 24),
			cleanText(item.StatementDate),
			formatMoney(item.StatementBalance),
			status,
		})
	}
	b.WriteString(t.renderTable(headers, rows, rightCols, attention))
	return b.String(), true
}

func renderReconcileDetailText(t ledgerTheme, data json.RawMessage) (string, bool) {
	var rec api.Reconciliation
	if err := json.Unmarshal(data, &rec); err != nil || rec.ID == "" {
		return "", false
	}
	rule := t.topRule()
	diffText := formatMoney(rec.Difference)
	if rec.Difference != "0.00" && rec.Difference != "-0.00" {
		rule = t.attentionRule()
		diffText = t.attentionCell(diffText)
	}
	pairs := [][2]string{
		{"Account", cleanText(strings.TrimSpace(rec.Account.Code + " " + rec.Account.Name))},
		{"Status", cleanText(rec.Status)},
		{"Statement date", cleanText(rec.StatementDate)},
		{"Statement balance", formatMoney(rec.StatementBalance) + " " + rec.Currency},
		{"Cleared balance", formatMoney(rec.ClearedBalance) + " " + rec.Currency},
		{"Difference", diffText},
		{"Selected lines", fmt.Sprintf("%d of %d", rec.SelectedCount, len(rec.Lines))},
	}
	return t.renderKV("RECONCILIATION", cleanText(rec.ID), rule, pairs), true
}

// ---- tax ------------------------------------------------------------------------------------

func renderTaxWorksheetText(t ledgerTheme, data json.RawMessage) (string, bool) {
	var ws api.TaxWorksheet
	if err := json.Unmarshal(data, &ws); err != nil || ws.TaxYear == 0 {
		return "", false
	}
	var b strings.Builder
	sub := fmt.Sprintf("%d  %s  %s basis  %s", ws.TaxYear, cleanText(ws.Form.Name), ws.Basis, ws.Currency)
	b.WriteString(t.title.Render("TAX WORKSHEET") + "  " + t.muted.Render(sub) + "\n")
	headers := []string{"LINE", "DESCRIPTION", "AMOUNT"}
	rightCols := map[int]bool{2: true}
	rows := [][]string{}
	boldRows := map[int]bool{}
	for _, part := range ws.Parts {
		rows = append(rows, []string{"", strings.ToUpper(cleanText(part.Label)), ""})
		for _, line := range part.Lines {
			if line.Kind == "total" || (line.Net != nil && *line.Net) {
				boldRows[len(rows)] = true
			}
			rows = append(rows, []string{
				cleanText(line.Number),
				shadowClip(line.Label, 44),
				formatMoney(line.Amount),
			})
		}
	}
	if len(rows) == 0 {
		b.WriteString(t.topRule() + "\n" + t.muted.Render("No tax lines mapped for this year."))
		return b.String(), true
	}
	b.WriteString(t.renderStatementTable(headers, rows, rightCols, boldRows))
	if len(ws.Unmapped) > 0 {
		b.WriteString("\n" + t.attentionCell(fmt.Sprintf("%d unmapped account(s)", len(ws.Unmapped))))
	}
	return b.String(), true
}

func renderTaxChecksText(t ledgerTheme, data json.RawMessage) (string, bool) {
	var tc api.TaxChecks
	if err := json.Unmarshal(data, &tc); err != nil || tc.Checks == nil {
		return "", false
	}
	var b strings.Builder
	b.WriteString(t.title.Render("TAX CHECKS") + "  " + t.muted.Render(fmt.Sprintf("%d (%s to %s)", tc.TaxYear, tc.From, tc.To)))
	if tc.Attention > 0 {
		b.WriteString("  " + t.attentionCell(fmt.Sprintf("%d need attention", tc.Attention)))
	}
	b.WriteString("\n")
	if len(tc.Checks) == 0 {
		b.WriteString(t.topRule() + "\n" + t.muted.Render("No checks reported."))
		return b.String(), true
	}
	headers := []string{"CHECK", "DETAIL", "STATE"}
	attention := map[int]bool{}
	rows := make([][]string, 0, len(tc.Checks))
	for i, chk := range tc.Checks {
		state := cleanText(chk.Status)
		if chk.Status != "ok" {
			attention[i] = true
			state = "■ " + state
		}
		rows = append(rows, []string{
			shadowClip(chk.Title, 24),
			shadowClip(chk.Detail, 42),
			state,
		})
	}
	b.WriteString(t.renderTable(headers, rows, nil, attention))
	return b.String(), true
}

func renderTaxVendorsText(t ledgerTheme, data json.RawMessage) (string, bool) {
	var tv api.TaxVendors
	if err := json.Unmarshal(data, &tv); err != nil || tv.Vendors == nil {
		return "", false
	}
	var b strings.Builder
	b.WriteString(t.title.Render("1099 VENDORS") + "  " + t.muted.Render(fmt.Sprintf("%d  threshold %s %s", tv.TaxYear, formatMoney(tv.Threshold.Amount), tv.Currency)))
	if tv.NeedW9 > 0 {
		b.WriteString("  " + t.attentionCell(fmt.Sprintf("%d need W-9", tv.NeedW9)))
	}
	b.WriteString("\n")
	if len(tv.Vendors) == 0 {
		b.WriteString(t.topRule() + "\n" + t.muted.Render("No 1099 vendors recorded for this year."))
		return b.String(), true
	}
	headers := []string{"ID", "VENDOR", "COUNTED", "W-9", "1099"}
	rightCols := map[int]bool{2: true}
	attention := map[int]bool{}
	rows := make([][]string, 0, len(tv.Vendors))
	for i, v := range tv.Vendors {
		status := string(v.Vendor.Reporting)
		if len(v.Attention) > 0 {
			attention[i] = true
			status = "■ " + status
		}
		rows = append(rows, []string{
			cleanText(v.Vendor.ID),
			shadowClip(v.Vendor.Name, 24),
			formatMoney(v.Counted),
			string(v.Vendor.W9),
			status,
		})
	}
	b.WriteString(t.renderTable(headers, rows, rightCols, attention))
	return b.String(), true
}

func renderTaxSalesText(t ledgerTheme, data json.RawMessage) (string, bool) {
	var ts api.TaxSalesSummary
	if err := json.Unmarshal(data, &ts); err != nil || ts.TaxYear == 0 {
		return "", false
	}
	var b strings.Builder
	b.WriteString(t.renderKV("SALES TAX", fmt.Sprintf("%d  %s", ts.TaxYear, ts.Currency), t.topRule(), [][2]string{
		{"Opening", formatMoney(ts.Opening)},
		{"Collected", formatMoney(ts.Collected)},
		{"Remitted", formatMoney(ts.Remitted)},
		{"Closing", formatMoney(ts.Closing)},
	}))
	if len(ts.Periods) > 0 {
		headers := []string{"PERIOD", "COLLECTED", "REMITTED", "CLOSING"}
		rightCols := map[int]bool{1: true, 2: true, 3: true}
		rows := make([][]string, 0, len(ts.Periods))
		for _, p := range ts.Periods {
			rows = append(rows, []string{
				cleanText(p.Key),
				formatMoney(p.Collected),
				formatMoney(p.Remitted),
				formatMoney(p.Closing),
			})
		}
		b.WriteString("\n\n" + t.renderTable(headers, rows, rightCols, nil))
	}
	return b.String(), true
}

// ---- stripe ---------------------------------------------------------------------------------

func renderStripeStatusText(t ledgerTheme, data json.RawMessage) (string, bool) {
	var st api.StripeStatus
	if err := json.Unmarshal(data, &st); err != nil || st.BookCurrency == "" {
		return "", false
	}
	rule := t.topRule()
	state := "Configured"
	if !st.Configured {
		rule = t.attentionRule()
		state = t.attentionCell("Not configured")
	} else if st.Payouts.Mismatched > 0 || st.Payouts.Held > 0 {
		rule = t.attentionRule()
	}
	pairs := [][2]string{
		{"Status", state},
		{"Through", optStr(st.Through, "not synced yet")},
		{"Payouts booked", fmt.Sprintf("%d of %d", st.Payouts.Booked, st.Payouts.Known)},
		{"Waiting", fmt.Sprintf("%d", st.Payouts.Waiting)},
	}
	if st.Payouts.Mismatched > 0 {
		pairs = append(pairs, [2]string{"Mismatched", t.attentionCell(fmt.Sprintf("%d", st.Payouts.Mismatched))})
	}
	if st.Balance.InTransit != nil {
		pairs = append(pairs, [2]string{"On the way", formatMoney(*st.Balance.InTransit) + " " + st.BookCurrency})
	}
	if st.Balance.Explanation != "" {
		pairs = append(pairs, [2]string{"Balance check", cleanText(st.Balance.Explanation)})
	}
	return t.renderKV("STRIPE", st.BookCurrency, rule, pairs), true
}

func renderStripePayoutsText(t ledgerTheme, data json.RawMessage) (string, bool) {
	var page api.StripePayoutPage
	if err := json.Unmarshal(data, &page); err != nil || page.Payouts == nil {
		return "", false
	}
	var b strings.Builder
	b.WriteString(t.title.Render("STRIPE PAYOUTS") + "  " + t.muted.Render(fmt.Sprintf("%d", page.Count)) + "\n")
	if len(page.Payouts) == 0 {
		b.WriteString(t.topRule() + "\n" + t.muted.Render("No Stripe payouts in this view."))
		return b.String(), true
	}
	headers := []string{"ARRIVAL", "PAYOUT", "AMOUNT", "TXNS", "BOOKING"}
	rightCols := map[int]bool{2: true, 3: true}
	attention := map[int]bool{}
	rows := make([][]string, 0, len(page.Payouts))
	for i, po := range page.Payouts {
		booking := cleanText(po.Booking)
		if booking == "mismatch" || booking == "held" || booking == "waiting" {
			attention[i] = true
			booking = "■ " + booking
		}
		rows = append(rows, []string{
			cleanText(po.ArrivalOn),
			cleanText(po.ID),
			formatMoney(po.Amount) + " " + cleanText(po.Currency),
			fmt.Sprintf("%d", po.MemberCount),
			booking,
		})
	}
	b.WriteString(t.renderTable(headers, rows, rightCols, attention))
	if page.Count > len(page.Payouts) {
		b.WriteString("\n" + t.muted.Render(fmt.Sprintf("Page %d  showing %d of %d", page.Page, len(page.Payouts), page.Count)))
	}
	return b.String(), true
}

// ---- plugins --------------------------------------------------------------------------------

func renderPluginListText(t ledgerTheme, data json.RawMessage) (string, bool) {
	var list api.PluginListOutput
	if err := json.Unmarshal(data, &list); err != nil || list.Plugins == nil {
		return "", false
	}
	var b strings.Builder
	b.WriteString(t.title.Render("INSTALLED PLUGINS") + "  " + t.muted.Render(fmt.Sprintf("%d", len(list.Plugins))) + "\n")
	if len(list.Plugins) == 0 {
		b.WriteString(t.topRule() + "\n" + t.muted.Render("No plugins installed yet. Run rastrata plugin search."))
		return b.String(), true
	}
	headers := []string{"PLUGIN", "VERSION", "AUTH", "LAST SYNC", "STATE"}
	attention := map[int]bool{}
	rows := make([][]string, 0, len(list.Plugins))
	for i, p := range list.Plugins {
		state := "ready"
		if !p.Enabled {
			state = "disabled"
		} else if !p.Ready {
			attention[i] = true
			state = "■ needs setup"
		}
		rows = append(rows, []string{
			cleanText(p.PluginID),
			"v" + cleanText(p.Version),
			cleanText(p.AuthKind),
			optStr(p.LastSyncAt, "never"),
			state,
		})
	}
	b.WriteString(t.renderTable(headers, rows, nil, attention))
	return b.String(), true
}

func renderPluginDetailText(t ledgerTheme, data json.RawMessage) (string, bool) {
	var p api.PluginDetailView
	if err := json.Unmarshal(data, &p); err != nil || p.PluginID == "" {
		return "", false
	}
	rule := t.topRule()
	state := "Ready"
	if !p.Enabled {
		state = "Disabled"
	} else if !p.Ready {
		rule = t.attentionRule()
		state = t.attentionCell("Needs configuration")
	}
	domains := "none (offline)"
	if len(p.Domains) > 0 {
		domains = strings.Join(p.Domains, ", ")
	}
	pairs := [][2]string{
		{"Plugin", cleanText(p.PluginID) + " v" + cleanText(p.Version)},
		{"Status", state},
		{"Auth", cleanText(p.AuthKind)},
		{"Domains", cleanText(domains)},
	}
	if p.AuthEnvVar != nil && *p.AuthEnvVar != "" {
		pairs = append(pairs, [2]string{"Env var", cleanText(*p.AuthEnvVar)})
	}
	return t.renderKV(cleanText(p.Name), "", rule, pairs), true
}

// ---- export & templates ---------------------------------------------------------------------

func renderExportListText(t ledgerTheme, data json.RawMessage) (string, bool) {
	var list api.ExportList
	if err := json.Unmarshal(data, &list); err != nil || list.Exports == nil {
		return "", false
	}
	var b strings.Builder
	b.WriteString(t.title.Render("EXPORTS") + "  " + t.muted.Render(fmt.Sprintf("%d", len(list.Exports))) + "\n")
	if len(list.Exports) == 0 {
		b.WriteString(t.topRule() + "\n" + t.muted.Render("No exports created yet. Run rastrata export create."))
		return b.String(), true
	}
	headers := []string{"ID", "CREATED", "FORMAT", "SIZE"}
	rightCols := map[int]bool{3: true}
	rows := make([][]string, 0, len(list.Exports))
	for _, e := range list.Exports {
		rows = append(rows, []string{
			cleanText(e.ID),
			cleanText(e.CreatedAt),
			cleanText(e.Format),
			fmt.Sprintf("%d B", e.Bytes),
		})
	}
	b.WriteString(t.renderTable(headers, rows, rightCols, nil))
	return b.String(), true
}

func renderTemplatesListText(t ledgerTheme, data json.RawMessage) (string, bool) {
	var list api.TemplateList
	if err := json.Unmarshal(data, &list); err != nil || list.Templates == nil {
		return "", false
	}
	var b strings.Builder
	b.WriteString(t.title.Render("CHART TEMPLATES") + "  " + t.muted.Render(fmt.Sprintf("%d templates", len(list.Templates))) + "\n")
	if len(list.Templates) == 0 {
		b.WriteString(t.topRule() + "\n" + t.muted.Render("No templates available."))
		return b.String(), true
	}
	headers := []string{"ID", "TEMPLATE", "ENTITY", "TAX FORM"}
	rows := make([][]string, 0, len(list.Templates))
	for _, tpl := range list.Templates {
		rows = append(rows, []string{
			cleanText(tpl.ID),
			shadowClip(tpl.Name, 28),
			cleanText(tpl.Entity),
			optStr(tpl.TaxFormName, "-"),
		})
	}
	b.WriteString(t.renderTable(headers, rows, nil, nil))
	return b.String(), true
}

func renderBanksStatusText(t ledgerTheme, data json.RawMessage) (string, bool) {
	var st api.BanksStatus
	if err := json.Unmarshal(data, &st); err != nil || st.Accounts == nil {
		return "", false
	}
	var b strings.Builder
	b.WriteString(t.title.Render("BANK CONNECTIONS") + "  " + t.muted.Render(fmt.Sprintf("%d accounts", len(st.Accounts))))
	if st.HeldCount > 0 {
		b.WriteString("  " + t.attentionCell(fmt.Sprintf("%d held", st.HeldCount)))
	}
	b.WriteString("\n")
	if len(st.Accounts) == 0 {
		b.WriteString(t.topRule() + "\n" + t.muted.Render("No bank accounts connected yet."))
		return b.String(), true
	}
	headers := []string{"ID", "BANK ACCOUNT", "BOOKED TO", "STATE"}
	attention := map[int]bool{}
	rows := make([][]string, 0, len(st.Accounts))
	for i, acc := range st.Accounts {
		label := strings.TrimSpace(cleanText(acc.Institution) + " " + cleanText(acc.Name))
		if acc.Last4 != nil && *acc.Last4 != "" {
			label += " (" + cleanText(*acc.Last4) + ")"
		}
		booked := "-"
		if acc.Booking != nil {
			booked = cleanText(acc.Booking.LedgerAccountID)
		}
		state := cleanText(string(acc.State))
		if acc.Attention != nil && *acc.Attention != "" {
			attention[i] = true
			state = "■ " + cleanText(*acc.Attention)
		} else if acc.State == "active" && acc.Booking == nil {
			attention[i] = true
			state = "■ unbooked"
		}
		rows = append(rows, []string{
			cleanText(acc.ID),
			shadowClip(label, 28),
			shadowClip(booked, 18),
			shadowClip(state, 24),
		})
	}
	b.WriteString(t.renderTable(headers, rows, nil, attention))
	return b.String(), true
}

func renderMembersListText(t ledgerTheme, data json.RawMessage) (string, bool) {
	var list api.MemberList
	if err := json.Unmarshal(data, &list); err != nil || list.Members == nil {
		return "", false
	}
	var b strings.Builder
	b.WriteString(t.title.Render("MEMBERS") + "  " + t.muted.Render(fmt.Sprintf("%d", len(list.Members))) + "\n")
	if len(list.Members) == 0 {
		b.WriteString(t.topRule() + "\n" + t.muted.Render("No members listed."))
		return b.String(), true
	}
	headers := []string{"USER ID", "EMAIL", "ROLE"}
	rows := make([][]string, 0, len(list.Members))
	for _, m := range list.Members {
		rows = append(rows, []string{
			cleanText(m.UserID),
			shadowClip(m.Email, 34),
			cleanText(m.Role),
		})
	}
	b.WriteString(t.renderTable(headers, rows, nil, nil))
	return b.String(), true
}
