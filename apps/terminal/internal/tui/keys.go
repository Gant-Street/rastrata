package tui

import (
	"strings"

	"charm.land/bubbles/v2/key"
)

// KeyMap defines every keyboard shortcut in Rastrata's TUI using Bubbles v2 key bindings.
type KeyMap struct {
	// Global
	ForceQuit key.Binding
	Quit      key.Binding
	Help      key.Binding
	HelpForm  key.Binding
	Errors    key.Binding
	Inspect   key.Binding
	Refresh   key.Binding
	Periods   key.Binding
	OpStatus  key.Binding
	Resume    key.Binding
	Back      key.Binding

	// Navigation across the 4 places
	Place1    key.Binding
	Place2    key.Binding
	Place3    key.Binding
	Place4    key.Binding
	NextPlace key.Binding
	PrevPlace key.Binding
	Up        key.Binding
	Down      key.Binding
	PageUp    key.Binding
	PageDown  key.Binding
	HomeKey   key.Binding
	EndKey    key.Binding
	Open      key.Binding

	// Transactions
	NextView   key.Binding
	PrevView   key.Binding
	Accept     key.Binding
	Categorize key.Binding
	Exclude    key.Binding
	New        key.Binding
	Discard    key.Binding
	Reverse    key.Binding
	Filter     key.Binding
	PrevPage   key.Binding
	NextPage   key.Binding

	// Accounts
	NextGroup     key.Binding
	PrevGroup     key.Binding
	ChangeAccount key.Binding
	CloseAccount  key.Binding
	BackToChart   key.Binding

	// Reports
	NextStatement key.Binding
	PrevStatement key.Binding
	PrevPeriod    key.Binding
	NextPeriod    key.Binding
	CustomDate    key.Binding

	// Forms
	NextField  key.Binding
	PrevField  key.Binding
	Save       key.Binding
	Submit     key.Binding
	Enter      key.Binding
	Picker     key.Binding
	Source     key.Binding
	AddLine    key.Binding
	RemoveLine key.Binding

	// Review / detail / confirm
	Commit       key.Binding
	RecoverDraft key.Binding
	ConfirmYes   key.Binding
	ConfirmNo    key.Binding
}

func newKeyMap() KeyMap {
	return KeyMap{
		ForceQuit: key.NewBinding(key.WithKeys("ctrl+c"), key.WithHelp("ctrl+c", "quit")),
		Quit:      key.NewBinding(key.WithKeys("q", "alt+q"), key.WithHelp("q", "quit")),
		Help:      key.NewBinding(key.WithKeys("?", "f1"), key.WithHelp("?", "help")),
		HelpForm:  key.NewBinding(key.WithKeys("f1"), key.WithHelp("f1", "help")),
		Errors:    key.NewBinding(key.WithKeys("e", "f2"), key.WithHelp("e", "error")),
		Inspect:   key.NewBinding(key.WithKeys("i"), key.WithHelp("i", "inspect")),
		Refresh:   key.NewBinding(key.WithKeys("r", "ctrl+r"), key.WithHelp("r", "refresh")),
		Periods:   key.NewBinding(key.WithKeys("p"), key.WithHelp("p", "periods")),
		OpStatus:  key.NewBinding(key.WithKeys("o"), key.WithHelp("o", "status")),
		Resume:    key.NewBinding(key.WithKeys("u"), key.WithHelp("u", "resume")),
		Back:      key.NewBinding(key.WithKeys("esc"), key.WithHelp("esc", "back")),

		Place1:    key.NewBinding(key.WithKeys("1"), key.WithHelp("1", "home")),
		Place2:    key.NewBinding(key.WithKeys("2"), key.WithHelp("2", "transactions")),
		Place3:    key.NewBinding(key.WithKeys("3"), key.WithHelp("3", "accounts")),
		Place4:    key.NewBinding(key.WithKeys("4"), key.WithHelp("4", "reports")),
		NextPlace: key.NewBinding(key.WithKeys("tab"), key.WithHelp("tab", "next place")),
		PrevPlace: key.NewBinding(key.WithKeys("shift+tab"), key.WithHelp("shift+tab", "prev place")),
		Up:        key.NewBinding(key.WithKeys("up", "k"), key.WithHelp("↑/k", "up")),
		Down:      key.NewBinding(key.WithKeys("down", "j"), key.WithHelp("↓/j", "down")),
		PageUp:    key.NewBinding(key.WithKeys("pgup", "ctrl+b"), key.WithHelp("pgup", "page up")),
		PageDown:  key.NewBinding(key.WithKeys("pgdown", "ctrl+f"), key.WithHelp("pgdn", "page down")),
		HomeKey:   key.NewBinding(key.WithKeys("home"), key.WithHelp("home", "first")),
		EndKey:    key.NewBinding(key.WithKeys("end"), key.WithHelp("end", "last")),
		Open:      key.NewBinding(key.WithKeys("enter"), key.WithHelp("enter", "open")),

		NextView:   key.NewBinding(key.WithKeys("v", "right", "l"), key.WithHelp("v", "view")),
		PrevView:   key.NewBinding(key.WithKeys("left", "h"), key.WithHelp("←/→", "view")),
		Accept:     key.NewBinding(key.WithKeys("a"), key.WithHelp("a", "accept")),
		Categorize: key.NewBinding(key.WithKeys("c"), key.WithHelp("c", "categorize")),
		Exclude:    key.NewBinding(key.WithKeys("x"), key.WithHelp("x", "exclude")),
		New:        key.NewBinding(key.WithKeys("n"), key.WithHelp("n", "new")),
		Discard:    key.NewBinding(key.WithKeys("d"), key.WithHelp("d", "discard")),
		Reverse:    key.NewBinding(key.WithKeys("x"), key.WithHelp("x", "reverse")),
		Filter:     key.NewBinding(key.WithKeys("f"), key.WithHelp("f", "filter")),
		PrevPage:   key.NewBinding(key.WithKeys("["), key.WithHelp("[/]", "page")),
		NextPage:   key.NewBinding(key.WithKeys("]"), key.WithHelp("]", "next page")),

		NextGroup:     key.NewBinding(key.WithKeys("g", "right", "l"), key.WithHelp("g", "group")),
		PrevGroup:     key.NewBinding(key.WithKeys("left", "h"), key.WithHelp("←/→", "group")),
		ChangeAccount: key.NewBinding(key.WithKeys("c"), key.WithHelp("c", "rename")),
		CloseAccount:  key.NewBinding(key.WithKeys("x"), key.WithHelp("x", "close")),
		BackToChart:   key.NewBinding(key.WithKeys("esc", "a", "backspace"), key.WithHelp("esc", "accounts")),

		NextStatement: key.NewBinding(key.WithKeys("t", "right", "l"), key.WithHelp("t", "statement")),
		PrevStatement: key.NewBinding(key.WithKeys("left", "h"), key.WithHelp("←/→", "statement")),
		PrevPeriod:    key.NewBinding(key.WithKeys("["), key.WithHelp("[/]", "period")),
		NextPeriod:    key.NewBinding(key.WithKeys("]"), key.WithHelp("]", "next period")),
		CustomDate:    key.NewBinding(key.WithKeys("d"), key.WithHelp("d", "date")),

		NextField:  key.NewBinding(key.WithKeys("tab", "down"), key.WithHelp("tab", "next field")),
		PrevField:  key.NewBinding(key.WithKeys("shift+tab", "up"), key.WithHelp("shift+tab", "prev field")),
		Save:       key.NewBinding(key.WithKeys("ctrl+s"), key.WithHelp("ctrl+s", "save")),
		Submit:     key.NewBinding(key.WithKeys("ctrl+enter", "alt+enter"), key.WithHelp("ctrl+enter", "review")),
		Enter:      key.NewBinding(key.WithKeys("enter"), key.WithHelp("enter", "next/submit")),
		Picker:     key.NewBinding(key.WithKeys("ctrl+p"), key.WithHelp("ctrl+p", "picker")),
		Source:     key.NewBinding(key.WithKeys("ctrl+g"), key.WithHelp("ctrl+g", "source")),
		AddLine:    key.NewBinding(key.WithKeys("ctrl+n"), key.WithHelp("ctrl+n", "add line")),
		RemoveLine: key.NewBinding(key.WithKeys("ctrl+d"), key.WithHelp("ctrl+d", "remove line")),

		Commit:       key.NewBinding(key.WithKeys("enter", "ctrl+enter", "ctrl+s"), key.WithHelp("enter", "commit")),
		RecoverDraft: key.NewBinding(key.WithKeys("r"), key.WithHelp("r", "recover draft")),
		ConfirmYes:   key.NewBinding(key.WithKeys("y"), key.WithHelp("y", "confirm")),
		ConfirmNo:    key.NewBinding(key.WithKeys("n", "esc"), key.WithHelp("n/esc", "cancel")),
	}
}

// contextKeyMap implements help.KeyMap dynamically for the active screen and permissions.
type contextKeyMap struct {
	short []key.Binding
	full  [][]key.Binding
}

func (c contextKeyMap) ShortHelp() []key.Binding  { return c.short }
func (c contextKeyMap) FullHelp() [][]key.Binding { return c.full }

func bindWith(b key.Binding, enabled bool, keys, desc string) key.Binding {
	out := b
	out.SetEnabled(enabled)
	if keys != "" || desc != "" {
		out.SetHelp(keys, desc)
	}
	return out
}

func (m *Model) activeKeyMap() contextKeyMap {
	k := m.Keys
	hasErr := m.LastError != ""
	errBind := bindWith(k.Errors, hasErr, "e", "error")

	if m.Busy {
		if !m.ActiveWrite {
			return contextKeyMap{
				short: []key.Binding{
					bindWith(k.Back, true, "esc", "stop waiting"),
					k.Quit,
				},
			}
		}
		return contextKeyMap{
			short: []key.Binding{
				bindWith(k.Back, true, "esc", "stop waiting"),
				bindWith(k.ForceQuit, true, "ctrl+c", "quit"),
			},
		}
	}

	switch m.Mode {
	case "unauthenticated":
		return contextKeyMap{
			short: []key.Binding{
				bindWith(k.Refresh, true, "r", "retry"),
				bindWith(k.Help, true, "?", "help"),
				k.Quit,
			},
		}
	case "form":
		if m.Form != nil && m.Form.Kind == "journal" {
			return contextKeyMap{
				short: []key.Binding{
					bindWith(k.NextField, true, "tab", "field"),
					bindWith(k.Picker, true, "ctrl+p", "account"),
					bindWith(k.AddLine, true, "ctrl+n", "line"),
					bindWith(k.Save, true, "ctrl+s", "save"),
					bindWith(k.Submit, true, "ctrl+enter", "review"),
					bindWith(k.Source, true, "ctrl+g", "source"),
					errBind,
					bindWith(k.HelpForm, true, "f1", "help"),
					k.Back,
				},
			}
		}
		return contextKeyMap{
			short: []key.Binding{
				bindWith(k.NextField, true, "tab", "field"),
				bindWith(k.Picker, true, "ctrl+p", "choices"),
				bindWith(k.Save, true, "ctrl+s", "submit"),
				errBind,
				bindWith(k.HelpForm, true, "f1", "help"),
				k.Back,
			},
		}
	case "review":
		canCommit := m.Plan != nil && m.Plan.Valid && m.canCommitPlan(m.Plan)
		return contextKeyMap{
			short: []key.Binding{
				bindWith(k.Commit, canCommit, "enter", "commit"),
				bindWith(k.Up, true, "↑/↓", "scroll"),
				bindWith(k.Back, true, "esc", "edit"),
				errBind,
			},
		}
	case "picker":
		return contextKeyMap{
			short: []key.Binding{
				bindWith(k.Up, true, "↑/↓", "select"),
				bindWith(k.Open, true, "enter", "choose"),
				k.Back,
			},
		}
	case "recovery":
		return contextKeyMap{
			short: []key.Binding{
				bindWith(k.OpStatus, true, "o", "inspect status"),
				bindWith(k.Resume, true, "u", "resume"),
				k.Back,
				k.Quit,
			},
		}
	case "leave", "discard":
		return contextKeyMap{
			short: []key.Binding{
				k.ConfirmYes,
				k.ConfirmNo,
			},
		}
	case "help":
		return contextKeyMap{
			short: []key.Binding{
				bindWith(k.Up, true, "↑/↓", "scroll"),
				bindWith(k.Back, true, "esc", "close"),
				k.Quit,
			},
		}
	case "detail":
		canReverse := m.DetailJournalID != "" && m.can("correct")
		canAcceptInbox := m.DetailInboxItem != nil && m.DetailInboxItem.Suggestion != nil && m.can("draft")
		canEditInbox := m.DetailInboxItem != nil && m.can("draft")
		canRecover := m.Form != nil && m.Form.Kind == "journal" && m.Form.DraftID != "" && m.DraftPostingOperationID != "" && (m.DraftReadStatus == "rejected" || m.DraftReadStatus == "posting") && m.can("draft")
		canOp := m.canInspectOperation()
		canInspect := m.DetailTitle != "Inspect"
		return contextKeyMap{
			short: []key.Binding{
				bindWith(k.Up, true, "↑/↓", "scroll"),
				k.Back,
				bindWith(k.Accept, canAcceptInbox, "a", "accept"),
				bindWith(k.Categorize, canEditInbox, "c", "categorize"),
				bindWith(k.Exclude, canEditInbox, "x", "exclude"),
				bindWith(k.Reverse, canReverse, "x", "reverse"),
				bindWith(k.RecoverDraft, canRecover, "r", "recover"),
				bindWith(k.OpStatus, canOp, "o", "status"),
				bindWith(k.Resume, canOp, "u", "resume"),
				bindWith(k.Inspect, canInspect, "i", "inspect"),
				k.Quit,
			},
		}
	case "periods":
		return contextKeyMap{
			short: []key.Binding{
				bindWith(k.Up, true, "↑/↓", "select"),
				bindWith(k.Open, m.can("close"), "enter", "close/reopen"),
				k.Inspect,
				k.Back,
				k.Help,
			},
		}
	}

	if m.Data.Book.Setup == nil {
		if !m.Loaded && m.LoadError != "" {
			return contextKeyMap{
				short: []key.Binding{
					bindWith(k.Refresh, true, "r", "retry"),
					bindWith(k.Errors, hasErr, "e", "details"),
					k.Help,
					k.Quit,
				},
			}
		}
		if !m.Loaded {
			return contextKeyMap{
				short: []key.Binding{
					bindWith(k.Refresh, true, "r", "retry"),
					errBind,
					k.Help,
					k.Quit,
				},
			}
		}
		if m.canSetupBook() {
			return contextKeyMap{
				short: []key.Binding{
					bindWith(k.Refresh, true, "r", "set up book"),
					errBind,
					k.Help,
					k.Quit,
				},
			}
		}
		return contextKeyMap{
			short: []key.Binding{
				bindWith(k.Refresh, true, "r", "refresh"),
				errBind,
				k.Help,
				k.Quit,
			},
		}
	}

	switch m.Area {
	case areaHome:
		openDesc := "activity"
		canOpen := len(m.homeAccounts()) > 0
		if m.homeReviewBannerSelected() {
			openDesc = "review"
			canOpen = true
		}
		return contextKeyMap{
			short: []key.Binding{
				bindWith(k.Open, canOpen, "enter", openDesc),
				k.Refresh,
				k.Periods,
				k.Inspect,
				errBind,
				k.Help,
				k.Quit,
			},
		}
	case areaTransactions:
		switch m.TxView {
		case txForReview:
			canAccept := m.selectedInboxCanAccept() && m.can("draft")
			hasItem := len(m.Data.Inbox.Items) > 0
			return contextKeyMap{
				short: []key.Binding{
					bindWith(k.NextView, true, "v", "view"),
					bindWith(k.Accept, canAccept, "a", "accept"),
					bindWith(k.Categorize, hasItem && m.can("draft"), "c", "categorize"),
					bindWith(k.Exclude, hasItem && m.can("draft"), "x", "exclude"),
					bindWith(k.New, m.can("draft"), "n", "new draft"),
					bindWith(k.Open, hasItem, "enter", "detail"),
					bindWith(k.PrevPage, m.Data.Inbox.Count > m.Data.Inbox.PageSize && m.Data.Inbox.PageSize > 0, "[/]", "page"),
					k.Inspect,
					errBind,
					k.Help,
				},
			}
		case txPosted:
			return contextKeyMap{
				short: []key.Binding{
					bindWith(k.NextView, true, "v", "view"),
					bindWith(k.Open, len(m.Data.Journal.Entries) > 0, "enter", "detail"),
					bindWith(k.New, m.can("draft"), "n", "new draft"),
					bindWith(k.Reverse, m.can("correct") && len(m.Data.Journal.Entries) > 0, "x", "reverse"),
					bindWith(k.Filter, true, "f", "filter"),
					bindWith(k.PrevPage, m.Data.Journal.Count > m.Data.Journal.PageSize && m.Data.Journal.PageSize > 0, "[/]", "page"),
					k.Inspect,
					errBind,
					k.Help,
				},
			}
		default: // txDrafts
			return contextKeyMap{
				short: []key.Binding{
					bindWith(k.NextView, true, "v", "view"),
					bindWith(k.Open, len(m.Data.Drafts.Drafts) > 0, "enter", "edit"),
					bindWith(k.New, m.can("draft"), "n", "new draft"),
					bindWith(k.Discard, m.can("draft") && len(m.Data.Drafts.Drafts) > 0, "d", "discard"),
					bindWith(k.PrevPage, m.Data.Drafts.Count > m.Data.Drafts.PageSize && m.Data.Drafts.PageSize > 0, "[/]", "page"),
					k.Inspect,
					errBind,
					k.Help,
				},
			}
		}
	case areaAccounts:
		if m.Data.Activity != nil {
			return contextKeyMap{
				short: []key.Binding{
					bindWith(k.Open, len(m.Data.Activity.Rows) > 0, "enter", "entry"),
					bindWith(k.Filter, true, "f", "range"),
					bindWith(k.PrevPage, m.Data.Activity.Count > m.Data.Activity.PageSize && m.Data.Activity.PageSize > 0, "[/]", "page"),
					k.BackToChart,
					k.Inspect,
					errBind,
					k.Help,
				},
			}
		}
		canCfg := m.can("configure")
		return contextKeyMap{
			short: []key.Binding{
				bindWith(k.Open, len(m.accounts()) > 0, "enter", "activity"),
				bindWith(k.NextGroup, true, "g", "group"),
				bindWith(k.New, canCfg, "n", "new"),
				bindWith(k.ChangeAccount, canCfg && len(m.accounts()) > 0, "c", "rename"),
				bindWith(k.CloseAccount, canCfg && len(m.accounts()) > 0, "x", "close"),
				bindWith(k.Filter, true, "f", "find"),
				k.Inspect,
				errBind,
				k.Help,
			},
		}
	case areaReports:
		return contextKeyMap{
			short: []key.Binding{
				bindWith(k.NextStatement, true, "t", "statement"),
				bindWith(k.PrevPeriod, true, "[/]", "period"),
				bindWith(k.CustomDate, true, "d", "date"),
				bindWith(k.Open, m.reportRowHasAccount(), "enter", "activity"),
				k.Inspect,
				errBind,
				k.Help,
			},
		}
	}

	return contextKeyMap{short: []key.Binding{k.Help, k.Quit}}
}

func (m *Model) helpContent() string {
	lines := []string{
		"Rastrata keyboard guide",
		"",
		"PLACES",
		"  1 Home            Cash, money in, money out, net profit, key accounts",
		"  2 Transactions    For review, Posted register, and Drafts",
		"  3 Accounts        Chart of accounts and Account activity",
		"  4 Reports         Profit & Loss, Balance Sheet, Cash Flow, Trial Balance",
		"  Tab / Shift+Tab   Switch place",
		"  p                 Fiscal periods (close or reopen)",
		"",
		"GLOBAL",
		"  ↑ / ↓ or j / k    Move selection or scroll",
		"  PgUp / PgDn       Scroll one page",
		"  Enter             Open selected item or drill into activity",
		"  Esc               Go back",
		"  i                 Inspect connection, revisions, and details",
		"  e or F2           Inspect the full last error",
		"  r or Ctrl+r       Refresh",
		"  ? or F1           Open or close this guide",
		"  q or Ctrl+c       Quit",
		"",
		"TRANSACTIONS",
		"  v or ← / →        Switch between For review, Posted, and Drafts",
		"  a                 Accept a suggested category",
		"  c                 Categorize a transaction for review",
		"  x                 Exclude a transaction for review, or reverse a posted entry",
		"  n                 Create a new journal draft",
		"  d                 Discard an editable draft (with confirmation)",
		"  f                 Filter posted entries",
		"  [ / ]             Previous or next page",
		"",
		"ACCOUNTS",
		"  g or ← / →        Filter by account type",
		"  Enter             Open account activity",
		"  n / c / x         Create, rename, or close an account",
		"  f                 Find an account (or change activity date range)",
		"",
		"REPORTS",
		"  t or ← / →        Switch statement (P&L, Balance Sheet, Cash Flow, Trial Balance)",
		"  [ / ]             Switch period (This year, This month, Last month)",
		"  d                 Set custom date range or revision",
		"  Enter             Open pinned account activity",
		"",
		"FORMS & SAFETY",
		"  Tab / Shift+Tab   Next or previous field",
		"  Ctrl+p            Open account or choice picker",
		"  Ctrl+s            Save draft (or submit form)",
		"  Ctrl+Enter        Save and request a posting preview",
		"  Ctrl+n / Ctrl+d   Add or remove journal line (minimum two)",
		"  Ctrl+g            Inspect source event",
		"  Enter on Review   Commit the exact reviewed plan",
		"  Esc while busy    Stop waiting; submitted writes may still complete",
		"                    Use o to inspect status or u to resume the original request.",
	}
	return strings.Join(lines, "\n")
}
