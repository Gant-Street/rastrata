package tui

import (
	"encoding/json"
	"fmt"
	"strconv"
	"strings"
	"time"

	"charm.land/bubbles/v2/textinput"
	tea "charm.land/bubbletea/v2"
	"github.com/Gant-Street/rastrata/apps/terminal/internal/api"
)

const journalHeaderFields = 6

type Field struct {
	Label, Path string
	Input       textinput.Model
	Choices     []string
}
type Form struct {
	Kind, Title, TargetID string
	BackMode              string
	Fields                []Field
	Focus                 int
	DraftID               string
	Version               int
	Original              api.JournalDraftData
	Dirty                 bool
	ReviewAfterSave       bool
}

var defaultInputStyles = NewTheme(true, false).TextInputStyles()

func field(label, path, value string, limit int, choices ...string) Field {
	return fieldStyled(label, path, value, limit, defaultInputStyles, choices...)
}

func (m *Model) field(label, path, value string, limit int, choices ...string) Field {
	return fieldStyled(label, path, value, limit, m.Theme.TextInputStyles(), choices...)
}

func fieldStyled(label, path, value string, limit int, styles textinput.Styles, choices ...string) Field {
	input := textinput.New()
	input.Prompt = ""
	input.CharLimit = limit
	input.SetValue(safe(value))
	input.SetVirtualCursor(false)
	input.SetWidth(32)
	input.SetStyles(styles)
	return Field{Label: label, Path: path, Input: input, Choices: choices}
}

func (f *Form) applyTheme(t Theme) {
	if f == nil {
		return
	}
	styles := t.TextInputStyles()
	for i := range f.Fields {
		f.Fields[i].Input.SetStyles(styles)
	}
}

func (f *Form) setWidth(width int) {
	if f == nil {
		return
	}
	w := max(5, width-8)
	for i := range f.Fields {
		f.Fields[i].Input.SetWidth(w)
	}
}

func (f *Form) focus(index int) tea.Cmd {
	if len(f.Fields) == 0 {
		return nil
	}
	for i := range f.Fields {
		f.Fields[i].Input.Blur()
	}
	f.Focus = (index + len(f.Fields)) % len(f.Fields)
	return f.Fields[f.Focus].Input.Focus()
}
func (f *Form) value(index int) string { return f.Fields[index].Input.Value() }
func (f *Form) retainedSource() bool {
	return f.Kind == "journal" && f.DraftID != "" && f.Original.Source != nil && f.value(3) == f.Original.Source.ID
}
func (f *Form) sourceFieldReadOnly() bool {
	return f.retainedSource() && (f.Focus == 4 || f.Focus == 5)
}
func (f *Form) draftData() api.JournalDraftData {
	data := api.JournalDraftData{Date: f.value(0), Reference: f.value(1), Narration: f.value(2), Lines: []api.JournalLine{}}
	if f.retainedSource() {
		data.Source = f.Original.Source
	} else if f.value(3) != "" {
		data.Source = &api.SourceEvent{ID: f.value(3), Description: f.value(4)}
		if f.value(5) != "" {
			value := f.value(5)
			data.Source.EvidenceReference = &value
		}
	}
	for i := journalHeaderFields; i+2 < len(f.Fields); i += 3 {
		data.Lines = append(data.Lines, api.JournalLine{AccountID: f.value(i), Debit: f.value(i + 1), Credit: f.value(i + 2)})
	}
	return data
}
func (f *Form) unchanged() bool {
	a, _ := json.Marshal(f.draftData())
	b, _ := json.Marshal(f.Original)
	return string(a) == string(b)
}
func (f *Form) addLine(account, debit, credit string) {
	f.addLineStyled(account, debit, credit, defaultInputStyles)
}
func (f *Form) addLineStyled(account, debit, credit string, styles textinput.Styles) {
	line := (len(f.Fields) - journalHeaderFields) / 3
	f.Fields = append(f.Fields,
		fieldStyled(fmt.Sprintf("Line %d account", line+1), fmt.Sprintf("input.data.lines[%d].accountId", line), account, 128, styles),
		fieldStyled("Debit", fmt.Sprintf("input.data.lines[%d].debit", line), debit, 19, styles),
		fieldStyled("Credit", fmt.Sprintf("input.data.lines[%d].credit", line), credit, 19, styles),
	)
}
func (f *Form) removeLine(line int) {
	at := journalHeaderFields + line*3
	f.Fields = append(f.Fields[:at], f.Fields[at+3:]...)
	for i := journalHeaderFields; i+2 < len(f.Fields); i += 3 {
		index := (i - journalHeaderFields) / 3
		f.Fields[i].Label = fmt.Sprintf("Line %d account", index+1)
		for offset, name := range []string{"accountId", "debit", "credit"} {
			f.Fields[i+offset].Path = fmt.Sprintf("input.data.lines[%d].%s", index, name)
		}
	}
}
func journalForm(data api.JournalDraftData, id string, version int) *Form {
	return journalFormStyled(data, id, version, defaultInputStyles)
}
func journalFormStyled(data api.JournalDraftData, id string, version int, styles textinput.Styles) *Form {
	f := &Form{
		Kind:     "journal",
		Title:    "Journal draft",
		DraftID:  id,
		Version:  version,
		Original: data,
		Fields: []Field{
			fieldStyled("Accounting date", "input.data.date", data.Date, 10, styles),
			fieldStyled("Reference", "input.data.reference", data.Reference, 80, styles),
			fieldStyled("Narration", "input.data.narration", data.Narration, 1000, styles),
		},
	}
	source := api.SourceEvent{}
	if data.Source != nil {
		source = *data.Source
	}
	evidence := ""
	if source.EvidenceReference != nil {
		evidence = *source.EvidenceReference
	}
	f.Fields = append(f.Fields,
		fieldStyled("Source ID (optional)", "input.data.source.id", source.ID, 128, styles),
		fieldStyled("Source description", "input.data.source.description", source.Description, 1000, styles),
		fieldStyled("Evidence reference", "input.data.source.evidenceReference", evidence, 1000, styles),
	)
	for _, line := range data.Lines {
		f.addLineStyled(line.AccountID, line.Debit, line.Credit, styles)
	}
	f.focus(0)
	return f
}
func (m *Model) setupForm() *Form {
	m.syncTheme()
	startOn := fmt.Sprintf("%04d-01-01", m.now().Year())
	f := &Form{
		Kind:  "setup",
		Title: "Set up your book",
		Fields: []Field{
			m.field("Business name", "input.name", m.BusinessName, 120),
			m.field("Business type (Ctrl+p)", "input.template", "sole-proprietor", 32, "sole-proprietor", "s-corporation", "partnership", "generic"),
			m.field("Accounting basis (Ctrl+p)", "input.basis", "cash", 10, "cash", "accrual"),
			m.field("Books start (YYYY-MM-DD)", "input.booksStartOn", startOn, 10),
		},
	}
	f.focus(0)
	return f
}

func (m *Model) categorizeInboxForm(item api.InboxItem) *Form {
	m.syncTheme()
	f := &Form{
		Kind:     "inbox-categorize",
		Title:    "Categorize transaction",
		TargetID: item.ID,
		Fields: []Field{
			m.field("Category account (Ctrl+p)", "input.accountId", "", 80),
			m.field("Description (optional)", "input.narration", safe(item.Line.Description), 300),
		},
	}
	f.focus(0)
	return f
}

func (m *Model) excludeInboxForm(item api.InboxItem) *Form {
	m.syncTheme()
	f := &Form{
		Kind:     "inbox-exclude",
		Title:    "Exclude transaction",
		TargetID: item.ID,
		Fields: []Field{
			m.field("Reason", "input.reason", "", 200),
		},
	}
	f.focus(0)
	return f
}
func (m *Model) date() string {
	now := m.now()
	today := now.Format("2006-01-02")
	if m.Data.Book.Setup == nil {
		return today
	}
	return defaultAsOf(m.Data.Book.Setup, now)
}
func (m *Model) openForm(f *Form, focusIndex int) tea.Cmd {
	m.syncTheme()
	f.applyTheme(m.Theme)
	f.setWidth(m.Width)
	if f.BackMode == "" {
		if m.Mode != "form" && m.Mode != "picker" && m.Mode != "leave" && m.Mode != "review" && m.Mode != "" {
			f.BackMode = m.Mode
		} else if m.Form != nil && m.Form.BackMode != "" {
			f.BackMode = m.Form.BackMode
		} else {
			f.BackMode = "list"
		}
	}
	m.Form = f
	m.Mode = "form"
	return m.Form.focus(focusIndex)
}
func (m *Model) newJournal(data *api.JournalDraftData) tea.Cmd {
	m.syncTheme()
	initial := api.JournalDraftData{Date: m.date(), Lines: []api.JournalLine{{}, {}}}
	if data != nil {
		initial = *data
	}
	m.Notice = "Drafts change no posted balances. Ctrl+p selects an account."
	m.NoticeTone = ""
	return m.openForm(journalFormStyled(initial, "", 0, m.Theme.TextInputStyles()), 0)
}
func (m *Model) accountForm(account *api.AccountRow, close bool) tea.Cmd {
	m.syncTheme()
	effective := m.Data.Accounts.SuggestedEffectiveOn
	var f *Form
	if account == nil {
		f = &Form{
			Kind:  "account-create",
			Title: "New account",
			Fields: []Field{
				m.field("Code", "input.code", "", 20),
				m.field("Name", "input.name", "", 120),
				m.field("Role", "input.role", "expense", 30, "asset", "liability", "equity", "income", "expense", "gain", "unrealizedGain"),
				m.field("Parent ID (optional)", "input.parentId", "", 128),
				m.field("Effective on", "input.effectiveOn", effective, 10),
			},
		}
	} else {
		title := "Rename account"
		if close {
			title = "Close account"
		}
		f = &Form{
			Kind:     "account-change",
			Title:    title,
			TargetID: account.ID,
			Fields: []Field{
				m.field("Name", "input.name", account.Name, 120),
				m.field("Close account", "input.close", strconv.FormatBool(close), 5, "false", "true"),
				m.field("Effective on", "input.effectiveOn", effective, 10),
			},
		}
	}
	return m.openForm(f, 0)
}
func (m *Model) reverseForm(id string) tea.Cmd {
	m.syncTheme()
	f := &Form{
		Kind:     "reverse",
		Title:    "Reverse journal entry",
		TargetID: id,
		Fields: []Field{
			m.field("Accounting date", "input.accountingDate", m.date(), 10),
			m.field("Reason", "input.reason", "", 500),
		},
	}
	return m.openForm(f, 0)
}
func (m *Model) periodForm(period api.PeriodRow) tea.Cmd {
	m.syncTheme()
	operation := "close"
	if period.Status == "closed" {
		operation = "reopen"
	}
	f := &Form{
		Kind:     "period",
		Title:    "Prepare period " + operation,
		TargetID: period.ID,
		Fields: []Field{
			m.field("Operation", "input.operation", operation, 10, "close", "reopen"),
			m.field("Reason", "input.reason", "", 500),
		},
	}
	return m.openForm(f, 1)
}
func (m *Model) statusForm() tea.Cmd {
	m.syncTheme()
	f := &Form{
		Kind:  "status",
		Title: "Inspect operation status",
		Fields: []Field{
			m.field("Operation ID", "input.operationId", m.LastOperationID, 128),
		},
	}
	return m.openForm(f, 0)
}
func (m *Model) dateForm() tea.Cmd {
	m.syncTheme()
	fromVal := ""
	if m.ReportFrom != nil {
		fromVal = *m.ReportFrom
	}
	revVal := ""
	if m.Revision != nil {
		revVal = *m.Revision
	}
	f := &Form{
		Kind:  "report-date",
		Title: "Report date range",
		Fields: []Field{
			m.field("As of", "input.asOf", m.AsOf, 10),
			m.field("From (blank = fiscal year start)", "input.from", fromVal, 10),
			m.field("Revision (blank = current)", "input.revision", revVal, 19),
		},
	}
	return m.openForm(f, 0)
}
func (m *Model) rangeForm() tea.Cmd {
	if m.Data.Activity == nil {
		return nil
	}
	m.syncTheme()
	f := &Form{
		Kind:  "activity-range",
		Title: "Filter account activity",
		Fields: []Field{
			m.field("From", "input.from", m.Data.Activity.From, 10),
			m.field("Through", "input.to", m.Data.Activity.To, 10),
		},
	}
	return m.openForm(f, 0)
}

// bookCalendarBounds computes the book's inclusive [start, end] ISO dates from setup.
func bookCalendarBounds(setup *api.BookSetup) (string, string) {
	if setup == nil {
		return "", ""
	}
	startMonth := 1
	if setup.FiscalYearStartMonth != nil && *setup.FiscalYearStartMonth >= 1 && *setup.FiscalYearStartMonth <= 12 {
		startMonth = *setup.FiscalYearStartMonth
	}
	startDate := fmt.Sprintf("%04d-%02d-01", setup.FiscalYear, startMonth)
	endYear := setup.FiscalYear
	if setup.CalendarThrough != nil && *setup.CalendarThrough > endYear {
		endYear = *setup.CalendarThrough
	}
	var endTime time.Time
	if startMonth == 1 {
		endTime = time.Date(endYear, time.December, 31, 0, 0, 0, 0, time.UTC)
	} else {
		endTime = time.Date(endYear+1, time.Month(startMonth), 0, 0, 0, 0, 0, time.UTC)
	}
	return startDate, endTime.Format("2006-01-02")
}

// defaultAsOf returns today's date clamped to the book's configured fiscal calendar.
func defaultAsOf(setup *api.BookSetup, now time.Time) string {
	today := now.Format("2006-01-02")
	if setup == nil {
		return today
	}
	startDate, endDate := bookCalendarBounds(setup)
	if startDate != "" && today < startDate {
		return startDate
	}
	if endDate != "" && today > endDate {
		return endDate
	}
	return today
}

// reportPeriodRange resolves (from, asOf) for the active report period preset,
// clamped cleanly to the book's configured fiscal calendar.
func reportPeriodRange(preset int, setup *api.BookSetup, customFrom *string, customAsOf string, now time.Time) (*string, string) {
	clampedToday := defaultAsOf(setup, now)
	calStart, calEnd := bookCalendarBounds(setup)
	clampDate := func(d string) string {
		if calStart != "" && d < calStart {
			return calStart
		}
		if calEnd != "" && d > calEnd {
			return calEnd
		}
		return d
	}

	switch preset {
	case periodThisMonth:
		t, err := time.Parse("2006-01-02", clampedToday)
		if err != nil {
			return nil, clampedToday
		}
		start := clampDate(time.Date(t.Year(), t.Month(), 1, 0, 0, 0, 0, time.UTC).Format("2006-01-02"))
		return &start, clampedToday
	case periodLastMonth:
		t, err := time.Parse("2006-01-02", clampedToday)
		if err != nil {
			return nil, clampedToday
		}
		firstOfThis := time.Date(t.Year(), t.Month(), 1, 0, 0, 0, 0, time.UTC)
		lastOfPrev := firstOfThis.AddDate(0, 0, -1)
		firstOfPrev := time.Date(lastOfPrev.Year(), lastOfPrev.Month(), 1, 0, 0, 0, 0, time.UTC)
		startStr := firstOfPrev.Format("2006-01-02")
		endStr := lastOfPrev.Format("2006-01-02")
		if calStart != "" && endStr < calStart {
			// Previous month precedes the book's calendar; clamp to first month of calendar.
			cs, err := time.Parse("2006-01-02", calStart)
			if err != nil {
				return &calStart, clampedToday
			}
			firstEnd := time.Date(cs.Year(), cs.Month()+1, 0, 0, 0, 0, 0, time.UTC).Format("2006-01-02")
			startStr = calStart
			endStr = clampDate(firstEnd)
		} else {
			startStr = clampDate(startStr)
			endStr = clampDate(endStr)
		}
		return &startStr, endStr
	case periodCustom:
		asOf := strings.TrimSpace(customAsOf)
		if asOf == "" {
			asOf = clampedToday
		}
		return customFrom, asOf
	default: // periodThisYear
		return nil, clampedToday
	}
}
