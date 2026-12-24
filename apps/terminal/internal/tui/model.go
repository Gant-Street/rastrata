package tui

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"charm.land/bubbles/v2/help"
	"charm.land/bubbles/v2/key"
	"charm.land/bubbles/v2/spinner"
	"charm.land/bubbles/v2/textinput"
	"charm.land/bubbles/v2/viewport"
	tea "charm.land/bubbletea/v2"
	"github.com/Gant-Street/rastrata/apps/terminal/internal/api"
	"github.com/charmbracelet/x/term"
)

const (
	areaHome         = 0
	areaTransactions = 1
	areaAccounts     = 2
	areaReports      = 3
	areaCount        = 4
)

const (
	txForReview = 0
	txPosted    = 1
	txDrafts    = 2
	txViewCount = 3
)

const (
	stmtProfitAndLoss = 0
	stmtBalanceSheet  = 1
	stmtCashFlow      = 2
	stmtTrialBalance  = 3
	stmtCount         = 4
)

const (
	periodThisYear  = 0
	periodThisMonth = 1
	periodLastMonth = 2
	periodCustom    = 3
)

const (
	groupAll         = 0
	groupAssets      = 1
	groupLiabilities = 2
	groupEquity      = 3
	groupIncome      = 4
	groupExpenses    = 5
	groupCount       = 6
)

type Snapshot struct {
	Book     api.BookContext
	Accounts api.AccountList
	Drafts   api.DraftPage
	Journal  api.JournalPage
	Inbox    api.InboxPage
	InboxOK  bool
	Reports  api.CoreReports
	CashFlow *api.CashFlow
	Periods  api.PeriodList
	Activity *api.AccountActivity
}

type Result struct {
	Epoch int
	Kind  string
	Value any
	Err   error
}

type Picker struct {
	Search         textinput.Model
	Choices        []Choice
	Cursor, Target int
}

type Choice struct {
	ID, Label string
	Disabled  bool
}

type reloadResult struct {
	Client   *api.Client
	Snapshot Snapshot
}

type reportsRefreshResult struct {
	Reports  api.CoreReports
	CashFlow *api.CashFlow
}

type inboxDraftsRefreshResult struct {
	Inbox   api.InboxPage
	InboxOK bool
	Drafts  api.DraftPage
}

type Model struct {
	Client                       *api.Client
	ReloadClient                 func() (*api.Client, error)
	BusinessName                 string
	Context                      context.Context
	Width, Height, Area          int
	Mode                         string
	Loaded                       bool
	LoadError                    string
	AuthReason                   string
	Data                         Snapshot
	AsOf                         string
	ReportFrom                   *string
	ReportPeriod                 int
	Revision                     *string
	Cursor                       [areaCount]int
	HomeScroll                   int
	ReportScroll                 int
	PeriodCursor                 int
	ActivityCursor               int
	TxPages                      [txViewCount]int
	ActivityPage                 int
	TxView                       int
	TxViewChosen                 bool
	AccountGroup                 int
	Statement                    int
	AccountSearch, JournalSearch string
	Form                         *Form
	Picker                       *Picker
	Plan                         *api.PreparedOperation
	Detail                       viewport.Model
	DetailTitle, DetailJournalID string
	DetailEntry                  *api.JournalEntry
	DetailInboxItem              *api.InboxItem
	LastDetailRaw                string
	BackMode, LastError          string
	Notice                       string
	NoticeTone                   string
	Busy                         bool
	BusyLabel                    string
	Epoch                        int
	Cancel                       context.CancelFunc
	LastOperationID              string
	DraftReadStatus              string
	DraftPostingOperationID      string
	ActiveWrite                  bool
	RecoverMode                  string
	NoColor                      bool
	NoConnections                bool
	IsDark                       bool
	Theme                        Theme
	Keys                         KeyMap
	Help                         help.Model
	Spinner                      spinner.Model
	Now                          func() time.Time
}

// Options configures optional host hooks for interactive TUI sessions.
type Options struct {
	// ReloadClient reloads credentials/endpoint from connections.json when retrying after sign-in.
	ReloadClient func() (*api.Client, error)
	// BusinessName is the connected business display name (when known from connections.json).
	BusinessName string
	// NoColor forces unstyled output with zero ANSI sequences (e.g. from --no-color).
	NoColor bool
	// NoConnections is true when launched with zero saved connections so offline startup opens onboarding.
	NoConnections bool
}

func NewModel(ctx context.Context, client *api.Client) *Model {
	return NewModelWithOptions(ctx, client, Options{})
}

func NewModelWithOptions(ctx context.Context, client *api.Client, opts Options) *Model {
	noColor := opts.NoColor || detectNoColor()
	isDark := detectInitialDark()
	theme := NewTheme(isDark, noColor)

	h := help.New()
	h.ShortSeparator = "  "
	h.FullSeparator = "  "
	h.Styles = theme.HelpStyles()
	h.SetWidth(98)

	sp := spinner.New(
		spinner.WithSpinner(spinner.MiniDot),
		spinner.WithStyle(theme.SpinnerStyle),
	)

	m := &Model{
		Client:        client,
		ReloadClient:  opts.ReloadClient,
		BusinessName:  strings.TrimSpace(opts.BusinessName),
		Context:       ctx,
		Width:         100,
		Height:        30,
		Area:          areaHome,
		Mode:          "list",
		TxView:        txForReview,
		Statement:     stmtProfitAndLoss,
		ReportPeriod:  periodThisYear,
		NoColor:       noColor,
		NoConnections: opts.NoConnections,
		IsDark:        isDark,
		Theme:         theme,
		Keys:          newKeyMap(),
		Help:          h,
		Spinner:       sp,
		TxPages:       [txViewCount]int{1, 1, 1},
		ActivityPage:  1,
		Now:           time.Now,
	}
	m.Detail = viewport.New()
	m.Detail.SoftWrap = true
	m.Detail.SetWidth(96)
	m.Detail.SetHeight(max(1, m.Height-7))
	return m
}

func Run(ctx context.Context, client *api.Client) error {
	return RunWithOptions(ctx, client, Options{})
}

func RunWithOptions(ctx context.Context, client *api.Client, opts Options) error {
	if !term.IsTerminal(os.Stdin.Fd()) || !term.IsTerminal(os.Stdout.Fd()) {
		return errors.New("tui requires an interactive terminal; use the headless commands for pipes")
	}
	m := NewModelWithOptions(ctx, client, opts)
	_, err := tea.NewProgram(m, tea.WithContext(ctx)).Run()
	return err
}

func (m *Model) now() time.Time {
	if m.Now != nil {
		return m.Now()
	}
	return time.Now()
}

func (m *Model) syncTheme() {
	if m.Theme.IsDark == m.IsDark && m.Theme.NoColor == m.NoColor && (m.NoColor || m.Theme.Ink != nil) {
		return
	}
	m.Theme = NewTheme(m.IsDark, m.NoColor)
	m.Help.Styles = m.Theme.HelpStyles()
	m.Spinner.Style = m.Theme.SpinnerStyle
	if m.Form != nil {
		m.Form.applyTheme(m.Theme)
	}
	if m.Picker != nil {
		m.Picker.Search.SetStyles(m.Theme.TextInputStyles())
	}
}

func (m *Model) can(perm string) bool {
	if len(m.Data.Book.Permissions) == 0 {
		return true
	}
	return slices.Contains(m.Data.Book.Permissions, perm)
}

func (m *Model) isReadOnly() bool {
	if len(m.Data.Book.Permissions) == 0 {
		return false
	}
	return !m.can("draft") && !m.can("post") && !m.can("configure") && !m.can("correct") && !m.can("close")
}

func (m *Model) canCommitPlan(plan *api.PreparedOperation) bool {
	if plan == nil {
		return false
	}
	switch plan.Kind {
	case "postDraft":
		return m.can("post")
	case "reverse", "reverseJournal":
		return m.can("correct")
	case "createAccount", "changeAccount", "reopenAccount":
		return m.can("configure")
	case "closePeriod", "reopenPeriod":
		return m.can("close")
	default:
		return !m.isReadOnly()
	}
}

func (m *Model) useBookConfigure() bool {
	return m.Data.Book.Mode == "hosted" || !m.can("provision")
}

func (m *Model) canSetupBook() bool {
	if m.useBookConfigure() {
		return m.can("configure")
	}
	return m.can("provision") || m.can("configure")
}

func (m *Model) canInspectOperation() bool {
	if m.Mode == "recovery" {
		return true
	}
	if m.DetailTitle == "Operation status" {
		return true
	}
	return m.DraftPostingOperationID != "" && (m.DraftReadStatus == "rejected" || m.DraftReadStatus == "posting")
}

func (m *Model) homeReviewBannerSelected() bool {
	return m.inboxToReviewCount() > 0 && m.Cursor[areaHome] == 0
}

func (m *Model) displayBusinessName() string {
	if m.Data.Book.Setup != nil && strings.TrimSpace(m.Data.Book.Setup.Name) != "" {
		return strings.TrimSpace(m.Data.Book.Setup.Name)
	}
	return strings.TrimSpace(m.BusinessName)
}

func (m *Model) quit() tea.Cmd {
	if m.Cancel != nil {
		m.Cancel()
		m.Cancel = nil
	}
	return tea.Quit
}

func (m *Model) Init() tea.Cmd {
	return tea.Batch(tea.RequestBackgroundColor, m.reload())
}

func (m *Model) task(kind, id string, work func(context.Context) (any, error)) tea.Cmd {
	return m.taskWithLabel(kind, id, "", work)
}

func (m *Model) taskWithLabel(kind, id, label string, work func(context.Context) (any, error)) tea.Cmd {
	if m.Cancel != nil {
		m.Cancel()
	}
	ctx, cancel := context.WithCancel(m.Context)
	m.Cancel = cancel
	m.Epoch++
	epoch := m.Epoch
	m.Busy = true
	m.BusyLabel = label
	m.ActiveWrite = id != ""
	if id != "" {
		m.LastOperationID = id
	}
	workCmd := func() tea.Msg {
		value, err := work(ctx)
		return Result{Epoch: epoch, Kind: kind, Value: value, Err: err}
	}
	return tea.Batch(workCmd, m.Spinner.Tick)
}

func (m *Model) reload() tea.Cmd {
	return m.reloadInternal(false)
}

func (m *Model) reloadWithClientRefresh() tea.Cmd {
	return m.reloadInternal(true)
}

func (m *Model) reloadInternal(refreshClient bool) tea.Cmd {
	client := m.Client
	reloadClient := m.ReloadClient
	asOf := m.AsOf
	reportFrom := m.ReportFrom
	period := m.ReportPeriod
	revision := m.Revision
	txPages := m.TxPages
	search := m.JournalSearch
	now := m.now()

	return m.taskWithLabel("reload", "", "Loading book", func(ctx context.Context) (any, error) {
		activeClient := client
		if (refreshClient || activeClient == nil) && reloadClient != nil {
			fresh, err := reloadClient()
			if err != nil {
				return reloadResult{Client: activeClient}, err
			}
			if fresh != nil {
				activeClient = fresh
			}
		}
		if activeClient == nil {
			return nil, errors.New("no Rastrata connection configured")
		}

		var data Snapshot
		var err error
		data.Book, err = activeClient.BookGet(ctx, api.Empty{}, "")
		if err != nil {
			return reloadResult{Client: activeClient}, err
		}
		if data.Book.Setup == nil {
			return reloadResult{Client: activeClient, Snapshot: data}, nil
		}
		if asOf == "" {
			reportFrom, asOf = reportPeriodRange(period, data.Book.Setup, reportFrom, "", now)
		}
		if revision == nil && data.Book.Head != nil {
			value := data.Book.Head.BookRevision
			revision = &value
		}

		gctx, cancel := context.WithCancel(ctx)
		defer cancel()

		var (
			wg     sync.WaitGroup
			mu     sync.Mutex
			reqErr error
		)
		recordErr := func(e error) {
			if e == nil {
				return
			}
			mu.Lock()
			if reqErr == nil {
				reqErr = e
				cancel()
			}
			mu.Unlock()
		}

		wg.Add(7)
		go func() {
			defer wg.Done()
			res, e := activeClient.AccountsList(gctx, api.Empty{}, "")
			if e != nil {
				recordErr(e)
				return
			}
			mu.Lock()
			data.Accounts = res
			mu.Unlock()
		}()
		go func() {
			defer wg.Done()
			page := max(1, txPages[txDrafts])
			res, e := activeClient.DraftsList(gctx, api.PageInput{Page: &page}, "")
			if e != nil {
				recordErr(e)
				return
			}
			mu.Lock()
			data.Drafts = res
			mu.Unlock()
		}()
		go func() {
			defer wg.Done()
			page := max(1, txPages[txPosted])
			status := "Posted"
			query := api.JournalQuery{Page: &page, Revision: revision, Status: &status}
			if search != "" {
				query.Text = &search
			}
			res, e := activeClient.JournalList(gctx, query, "")
			if e != nil {
				recordErr(e)
				return
			}
			mu.Lock()
			data.Journal = res
			mu.Unlock()
		}()
		go func() {
			defer wg.Done()
			res, e := activeClient.ReportsGet(gctx, api.ReportsInput{AsOf: asOf, From: reportFrom, Revision: revision}, "")
			if e != nil {
				recordErr(e)
				return
			}
			mu.Lock()
			data.Reports = res
			mu.Unlock()
		}()
		go func() {
			defer wg.Done()
			res, e := activeClient.PeriodsList(gctx, api.Empty{}, "")
			if e != nil {
				recordErr(e)
				return
			}
			mu.Lock()
			data.Periods = res
			mu.Unlock()
		}()
		go func() {
			defer wg.Done()
			page := max(1, txPages[txForReview])
			statuses := []string{"new", "proposed"}
			res, e := activeClient.InboxList(gctx, api.InboxListInput{
				Filter: &api.InboxFilter{Status: &statuses},
				Page:   &page,
			}, "")
			if e == nil {
				mu.Lock()
				data.Inbox = res
				data.InboxOK = true
				mu.Unlock()
			}
		}()
		go func() {
			defer wg.Done()
			res, e := activeClient.ReportsCashFlow(gctx, api.CashFlowInput{AsOf: asOf, From: reportFrom, Revision: revision}, "")
			if e == nil {
				mu.Lock()
				cf := res
				data.CashFlow = &cf
				mu.Unlock()
			}
		}()

		wg.Wait()
		if reqErr != nil {
			return reloadResult{Client: activeClient}, reqErr
		}
		return reloadResult{Client: activeClient, Snapshot: data}, nil
	})
}

func (m *Model) refreshInbox() tea.Cmd {
	client, page := m.Client, max(1, m.TxPages[txForReview])
	return m.taskWithLabel("refresh-inbox", "", "Loading review queue", func(ctx context.Context) (any, error) {
		statuses := []string{"new", "proposed"}
		return client.InboxList(ctx, api.InboxListInput{
			Filter: &api.InboxFilter{Status: &statuses},
			Page:   &page,
		}, "")
	})
}

func (m *Model) refreshJournal() tea.Cmd {
	client, page, revision, search := m.Client, max(1, m.TxPages[txPosted]), m.Revision, m.JournalSearch
	return m.taskWithLabel("refresh-journal", "", "Loading posted register", func(ctx context.Context) (any, error) {
		status := "Posted"
		query := api.JournalQuery{Page: &page, Revision: revision, Status: &status}
		if search != "" {
			query.Text = &search
		}
		return client.JournalList(ctx, query, "")
	})
}

func (m *Model) refreshDrafts() tea.Cmd {
	client, page := m.Client, max(1, m.TxPages[txDrafts])
	return m.taskWithLabel("refresh-drafts", "", "Loading drafts", func(ctx context.Context) (any, error) {
		return client.DraftsList(ctx, api.PageInput{Page: &page}, "")
	})
}

func (m *Model) refreshInboxAndDrafts() tea.Cmd {
	client := m.Client
	inboxPage := max(1, m.TxPages[txForReview])
	draftPage := max(1, m.TxPages[txDrafts])
	return m.taskWithLabel("refresh-inbox-drafts", "", "Updating transactions", func(ctx context.Context) (any, error) {
		var (
			wg  sync.WaitGroup
			out inboxDraftsRefreshResult
			err error
		)
		wg.Add(2)
		go func() {
			defer wg.Done()
			statuses := []string{"new", "proposed"}
			if res, e := client.InboxList(ctx, api.InboxListInput{
				Filter: &api.InboxFilter{Status: &statuses},
				Page:   &inboxPage,
			}, ""); e == nil {
				out.Inbox = res
				out.InboxOK = true
			}
		}()
		go func() {
			defer wg.Done()
			res, e := client.DraftsList(ctx, api.PageInput{Page: &draftPage}, "")
			if e != nil {
				err = e
				return
			}
			out.Drafts = res
		}()
		wg.Wait()
		if err != nil {
			return nil, err
		}
		return out, nil
	})
}

func (m *Model) refreshReports() tea.Cmd {
	client := m.Client
	from, asOf := reportPeriodRange(m.ReportPeriod, m.Data.Book.Setup, m.ReportFrom, m.AsOf, m.now())
	revision := m.Revision
	return m.taskWithLabel("refresh-reports", "", "Loading reports", func(ctx context.Context) (any, error) {
		var (
			wg  sync.WaitGroup
			mu  sync.Mutex
			out reportsRefreshResult
			err error
		)
		wg.Add(2)
		go func() {
			defer wg.Done()
			res, e := client.ReportsGet(ctx, api.ReportsInput{AsOf: asOf, From: from, Revision: revision}, "")
			mu.Lock()
			if e != nil {
				err = e
			} else {
				out.Reports = res
			}
			mu.Unlock()
		}()
		go func() {
			defer wg.Done()
			if res, e := client.ReportsCashFlow(ctx, api.CashFlowInput{AsOf: asOf, From: from, Revision: revision}, ""); e == nil {
				cf := res
				mu.Lock()
				out.CashFlow = &cf
				mu.Unlock()
			}
		}()
		wg.Wait()
		if err != nil {
			return nil, err
		}
		return out, nil
	})
}

func (m *Model) acceptInboxItem(item *api.InboxItem) tea.Cmd {
	if !m.can("draft") {
		m.Notice = "Read-only access cannot accept transactions."
		m.NoticeTone = "attention"
		return nil
	}
	if item == nil {
		return nil
	}
	if item.Suggestion == nil {
		m.Notice = "No suggestion on this transaction yet."
		m.NoticeTone = ""
		return nil
	}
	client := m.Client
	itemIDs := []string{item.ID}
	opID := api.NewOperationID()
	return m.taskWithLabel("inbox-accepted", opID, "Accepting suggestion", func(ctx context.Context) (any, error) {
		return client.InboxAccept(ctx, api.InboxAcceptInput{ItemIds: &itemIDs}, opID)
	})
}

func (m *Model) acceptSelectedInbox() tea.Cmd {
	return m.acceptInboxItem(m.selectedInboxItem())
}

func (m *Model) prepareDraft() tea.Cmd {
	if m.Form == nil || m.Form.DraftID == "" {
		return nil
	}
	client, id, version := m.Client, m.Form.DraftID, m.Form.Version
	operation := api.NewOperationID()
	return m.taskWithLabel("plan", operation, "Preparing posting preview", func(ctx context.Context) (any, error) {
		return client.JournalPrepare(ctx, api.DraftVersionInput{DraftID: id, ExpectedVersion: version}, operation)
	})
}

func (m *Model) recoverDraft() tea.Cmd {
	if !m.can("draft") {
		return nil
	}
	if m.Form == nil || m.Form.Kind != "journal" || m.Form.DraftID == "" || m.DraftPostingOperationID == "" || (m.DraftReadStatus != "rejected" && m.DraftReadStatus != "posting") {
		return nil
	}
	client := m.Client
	input := api.DraftRecoveryInput{DraftID: m.Form.DraftID, ExpectedVersion: m.Form.Version, PostingOperationID: m.DraftPostingOperationID}
	operation := api.NewOperationID()
	return m.taskWithLabel("recovered", operation, "Recovering draft", func(ctx context.Context) (any, error) {
		return client.DraftsRecover(ctx, input, operation)
	})
}

func (m *Model) saveDraft(review bool) tea.Cmd {
	f := m.Form
	if f == nil {
		return nil
	}
	if f.DraftID != "" && f.unchanged() {
		if review {
			return m.prepareDraft()
		}
		m.Notice = "Draft is already saved."
		m.NoticeTone = ""
		return nil
	}
	f.ReviewAfterSave = review
	client, id, version, data := m.Client, f.DraftID, f.Version, f.draftData()
	operation := api.NewOperationID()
	return m.taskWithLabel("saved", operation, "Saving draft", func(ctx context.Context) (any, error) {
		if id == "" {
			return client.DraftsCreate(ctx, api.DraftCreateInput{Data: data}, operation)
		}
		return client.DraftsSave(ctx, api.DraftSaveInput{DraftID: id, ExpectedVersion: version, Data: data}, operation)
	})
}

func (m *Model) submitForm() tea.Cmd {
	f, client := m.Form, m.Client
	if f == nil {
		return nil
	}
	id := api.NewOperationID()
	switch f.Kind {
	case "journal":
		return m.saveDraft(true)
	case "setup":
		name := strings.TrimSpace(f.value(0))
		tplID := strings.TrimSpace(f.value(1))
		if tplID == "" {
			tplID = "sole-proprietor"
		}
		basis := strings.TrimSpace(f.value(2))
		if basis == "" {
			basis = "cash"
		}
		if basis != "cash" && basis != "accrual" {
			m.Notice = "Accounting basis: choose cash or accrual."
			m.NoticeTone = "error"
			return nil
		}
		booksStartOn := strings.TrimSpace(f.value(3))
		nowYear := m.now().Year()
		if booksStartOn == "" {
			booksStartOn = fmt.Sprintf("%04d-01-01", nowYear)
		}
		taxYear := nowYear
		if len(booksStartOn) >= 4 {
			if y, err := strconv.Atoi(booksStartOn[:4]); err == nil && y >= 2000 && y <= 2100 {
				taxYear = y
			}
		}
		useConfigure := m.useBookConfigure()
		return m.taskWithLabel("configured", id, "Creating book", func(ctx context.Context) (any, error) {
			var accounts []api.InitialAccount
			if detail, err := client.TemplatesGet(ctx, api.TemplateGetInput{
				TemplateID: tplID,
				Basis:      &basis,
				TaxYear:    &taxYear,
			}, ""); err == nil && len(detail.Accounts) > 0 {
				accounts = make([]api.InitialAccount, 0, len(detail.Accounts))
				for _, acc := range detail.Accounts {
					tags := acc.Tags
					var tagsPtr *api.AccountTags
					if tags.CashFlowClass != nil || tags.TaxLine != nil || tags.RoleKey != nil || tags.Kind != nil {
						tagsPtr = &tags
					}
					accounts = append(accounts, api.InitialAccount{
						Code:       acc.Code,
						Name:       acc.Name,
						Role:       acc.Role,
						ParentCode: acc.ParentCode,
						Tags:       tagsPtr,
					})
				}
			} else {
				accounts = []api.InitialAccount{
					{Code: "1000", Name: "Cash", Role: "asset"},
					{Code: "3000", Name: "Owner capital", Role: "equity"},
					{Code: "4000", Name: "Revenue", Role: "income"},
					{Code: "5000", Name: "Expense", Role: "expense"},
				}
			}
			calThrough := max(nowYear, taxYear)
			startMonth := 1
			input := api.BookSetup{
				Name:                 name,
				Currency:             "USD",
				FiscalYear:           2000,
				FiscalYearStartMonth: &startMonth,
				CalendarThrough:      &calThrough,
				BooksStartOn:         &booksStartOn,
				PeriodModel:          "monthly",
				Basis:                &basis,
				Accounts:             accounts,
			}
			if useConfigure {
				return client.BookConfigure(ctx, input, id)
			}
			return client.BookSetup(ctx, input, id)
		})
	case "inbox-categorize":
		acctID := strings.TrimSpace(f.value(0))
		if acctID == "" {
			m.Notice = "Choose a category account (Ctrl+p)."
			m.NoticeTone = "error"
			return nil
		}
		itemIDs := []string{f.TargetID}
		input := api.InboxCategorizeInput{
			ItemIds:   &itemIDs,
			AccountID: &acctID,
		}
		if narr := strings.TrimSpace(f.value(1)); narr != "" {
			input.Narration = &narr
		}
		return m.taskWithLabel("inbox-categorized", id, "Categorizing transaction", func(ctx context.Context) (any, error) {
			return client.InboxCategorize(ctx, input, id)
		})
	case "inbox-exclude":
		reason := strings.TrimSpace(f.value(0))
		if reason == "" {
			m.Notice = "Enter a reason for excluding this transaction."
			m.NoticeTone = "error"
			return nil
		}
		itemIDs := []string{f.TargetID}
		return m.taskWithLabel("inbox-excluded", id, "Excluding transaction", func(ctx context.Context) (any, error) {
			return client.InboxExclude(ctx, api.InboxExcludeInput{ItemIds: &itemIDs, Reason: reason}, id)
		})
	case "account-create":
		input := api.AccountCreateInput{Code: f.value(0), Name: f.value(1), Role: f.value(2), EffectiveOn: f.value(4)}
		if f.value(3) != "" {
			parent := f.value(3)
			input.ParentID = &parent
		}
		return m.taskWithLabel("plan", id, "Preparing new account", func(ctx context.Context) (any, error) { return client.AccountsPrepareCreate(ctx, input, id) })
	case "account-change":
		closeVal, err := strconv.ParseBool(f.value(1))
		if err != nil {
			m.Notice = "Close account: use true or false."
			m.NoticeTone = "error"
			return nil
		}
		input := api.AccountChangeInput{AccountID: f.TargetID, Name: f.value(0), Close: closeVal, EffectiveOn: f.value(2)}
		return m.taskWithLabel("plan", id, "Preparing account change", func(ctx context.Context) (any, error) { return client.AccountsPrepareChange(ctx, input, id) })
	case "reverse":
		input := api.ReverseInput{JournalID: f.TargetID, AccountingDate: f.value(0), Reason: f.value(1)}
		return m.taskWithLabel("plan", id, "Preparing reversal", func(ctx context.Context) (any, error) { return client.JournalPrepareReverse(ctx, input, id) })
	case "period":
		input := api.PeriodInput{PeriodID: f.TargetID, Operation: f.value(0), Reason: f.value(1)}
		return m.taskWithLabel("plan", id, "Preparing period change", func(ctx context.Context) (any, error) { return client.PeriodsPrepare(ctx, input, id) })
	case "status":
		operation := f.value(0)
		m.LastOperationID = operation
		return m.taskWithLabel("status", "", "Checking operation status", func(ctx context.Context) (any, error) {
			return client.OperationsGet(ctx, api.OperationInput{OperationID: operation}, "")
		})
	case "report-date":
		m.AsOf = strings.TrimSpace(f.value(0))
		m.ReportFrom = nil
		if fromVal := strings.TrimSpace(f.value(1)); fromVal != "" {
			m.ReportFrom = &fromVal
		}
		m.Revision = nil
		if len(f.Fields) > 2 {
			if rev := strings.TrimSpace(f.value(2)); rev != "" {
				m.Revision = &rev
			}
		}
		m.ReportPeriod = periodCustom
		m.Mode = "list"
		m.Form = nil
		return m.refreshReports()
	case "activity-range":
		if m.Data.Activity == nil {
			return nil
		}
		scope := *m.Data.Activity
		input := api.ActivityInput{
			AccountID:      scope.Account.ID,
			AsOf:           scope.AsOf,
			Revision:       &scope.Revision,
			PopulationHash: &scope.PopulationHash,
			From:           f.value(0),
			To:             f.value(1),
		}
		m.Mode = "list"
		m.Form = nil
		return m.taskWithLabel("activity", "", "Loading account activity", func(ctx context.Context) (any, error) { return client.ActivityGet(ctx, input, "") })
	case "search":
		m.JournalSearch = f.value(0)
		m.TxPages[txPosted] = 1
		m.Mode = "list"
		m.Form = nil
		return m.refreshJournal()
	case "account-search":
		m.AccountSearch = f.value(0)
		m.Cursor[areaAccounts] = 0
		m.Mode = "list"
		m.Form = nil
		return nil
	}
	return nil
}

func (m *Model) commit() tea.Cmd {
	if m.Plan == nil {
		return nil
	}
	if !m.Plan.Valid {
		m.Notice = "This preparation is invalid. Correct the input and review a new plan."
		m.NoticeTone = "error"
		return nil
	}
	if !m.canCommitPlan(m.Plan) {
		m.Notice = "Current access cannot commit this operation."
		m.NoticeTone = "attention"
		return nil
	}
	client, plan := m.Client, *m.Plan
	return m.taskWithLabel("receipt", plan.PlanID, "Committing reviewed plan", func(ctx context.Context) (any, error) {
		return client.OperationsCommit(ctx, api.CommitInput{PlanID: plan.PlanID, PlanHash: plan.PlanHash}, plan.PlanID)
	})
}

func (m *Model) resume() tea.Cmd {
	client, id := m.Client, m.LastOperationID
	if id == "" {
		m.Notice = "Select an operation identity first."
		m.NoticeTone = ""
		return nil
	}
	return m.taskWithLabel("resume", id, "Resuming retained request", func(ctx context.Context) (any, error) { return client.Resume(ctx, id) })
}

func (m *Model) activity(accountID string, page int) tea.Cmd {
	client, report := m.Client, m.Data.Reports
	input := api.ActivityInput{
		AccountID:      accountID,
		AsOf:           report.AsOf,
		Revision:       &report.BookRevision,
		PopulationHash: &report.PopulationHash,
		From:           report.PeriodStart,
		To:             report.AsOf,
		Page:           &page,
	}
	if m.Data.Activity != nil && m.Data.Activity.Account.ID == accountID {
		current := m.Data.Activity
		input.AsOf = current.AsOf
		input.Revision = &current.Revision
		input.PopulationHash = &current.PopulationHash
		input.From = current.From
		input.To = current.To
	}
	m.Area = areaAccounts
	m.ActivityPage = page
	return m.taskWithLabel("activity", "", "Loading account activity", func(ctx context.Context) (any, error) { return client.ActivityGet(ctx, input, "") })
}

func (m *Model) journal(id string, pinned bool) tea.Cmd {
	client := m.Client
	input := api.JournalGetInput{JournalID: id}
	if pinned && m.Data.Activity != nil {
		scope := m.Data.Activity
		input.Revision = &scope.Revision
		input.AsOf = &scope.AsOf
		input.PopulationHash = &scope.PopulationHash
	} else if m.Data.Journal.Scope.Revision != "" {
		revision := m.Data.Journal.Scope.Revision
		input.Revision = &revision
	}
	return m.taskWithLabel("entry", "", "Loading journal entry", func(ctx context.Context) (any, error) { return client.JournalGet(ctx, input, "") })
}

func (m *Model) detail(title, content string) {
	if m.Mode != "detail" && m.Mode != "help" {
		m.BackMode = m.Mode
	}
	m.Mode = "detail"
	m.DetailTitle = title
	if title != "Inspect" {
		m.DetailJournalID = ""
		m.DetailEntry = nil
		m.DetailInboxItem = nil
		m.LastDetailRaw = ""
	}
	m.Detail.SetContent(content)
	m.Detail.GotoTop()
}

func (m *Model) openHelp() {
	if m.Mode == "help" {
		m.closeOverlay()
		return
	}
	if m.Mode != "detail" {
		m.BackMode = m.Mode
	}
	m.Mode = "help"
	m.DetailTitle = "Keyboard guide"
	m.Detail.SetContent(m.helpContent())
	m.Detail.GotoTop()
}

func (m *Model) closeOverlay() {
	back := m.BackMode
	if back == "" || back == "detail" || back == "help" {
		back = "list"
	}
	m.Mode = back
}

func authFailureReason(err error) (string, bool) {
	var failure *api.Error
	if !errors.As(err, &failure) {
		return "", false
	}
	code := ""
	retryable := false
	if failure.Response.Error != nil {
		code = failure.Response.Error.Code
		retryable = failure.Response.Error.Retryable
	}
	switch code {
	case "token_revoked", "key_revoked":
		return "Your access key was revoked. Sign in again to reconnect.", true
	case "token_expired", "key_expired":
		return "Your access key has expired. Sign in again to reconnect.", true
	case "token_invalid", "key_invalid":
		return "Your saved access key is no longer valid. Sign in again to reconnect.", true
	case "credential_not_for_this_service":
		return "Your saved credential is not valid for this service. Sign in again to reconnect.", true
	case "authentication_required":
		return "Sign in to open your books.", true
	case "exchange_failed":
		if !retryable {
			return "Your access key was not accepted. Sign in again to reconnect.", true
		}
	}
	if failure.Status == 401 {
		return "Sign in to open your books.", true
	}
	return "", false
}

func isAuthRequired(err error) bool {
	_, ok := authFailureReason(err)
	return ok
}

func isConnectionFailed(err error) bool {
	var failure *api.Error
	if !errors.As(err, &failure) {
		return false
	}
	return failure.Response.Error != nil && failure.Response.Error.Code == "connection_failed"
}

func (m *Model) response(result Result) tea.Cmd {
	if result.Epoch != m.Epoch {
		return nil
	}
	m.Busy = false
	m.BusyLabel = ""
	if m.Cancel != nil {
		m.Cancel()
		m.Cancel = nil
	}
	if rr, ok := result.Value.(reloadResult); ok && rr.Client != nil {
		m.Client = rr.Client
	}
	if result.Err != nil {
		if reason, ok := authFailureReason(result.Err); ok && (result.Kind == "reload" || !m.ActiveWrite) {
			m.Mode = "unauthenticated"
			m.AuthReason = reason
			m.LoadError = ""
			m.LastError = ""
			m.Notice = ""
			m.NoticeTone = ""
			return nil
		}
		if result.Kind == "reload" && !m.Loaded && isConnectionFailed(result.Err) && m.NoConnections {
			m.Mode = "unauthenticated"
			m.AuthReason = "No business connected yet. Sign in to connect your books."
			m.LoadError = ""
			m.LastError = ""
			m.Notice = ""
			m.NoticeTone = ""
			return nil
		}
		errMsg := result.Err.Error()
		var failure *api.Error
		if errors.As(result.Err, &failure) {
			if failure.OperationID() != "" {
				m.LastOperationID = failure.OperationID()
			}
			if failure.Response.Error != nil {
				for _, fieldError := range failure.Response.Error.Details {
					errMsg += "  " + fieldError.Path + ": " + fieldError.Message
					if m.Form != nil {
						for i, f := range m.Form.Fields {
							if f.Path == fieldError.Path {
								m.Form.focus(i)
							}
						}
					}
				}
			}
		}
		m.LastError = errMsg
		displayErr := errMsg
		if isConnectionFailed(result.Err) {
			endpoint := ""
			if m.Client != nil {
				endpoint = m.Client.Endpoint
			}
			if endpoint != "" {
				displayErr = "Could not reach Rastrata at " + endpoint + "."
			} else {
				displayErr = "Could not reach Rastrata."
			}
		}
		if result.Kind == "reload" && !m.Loaded && m.Data.Book.Setup == nil {
			if m.Mode == "unauthenticated" {
				m.Notice = "ERROR  " + displayErr + "  (e for details)"
				m.NoticeTone = "error"
			} else {
				m.LoadError = displayErr
				m.Notice = ""
				m.NoticeTone = ""
			}
			return nil
		}
		m.Notice = "ERROR  " + displayErr + "  (e for details)"
		m.NoticeTone = "error"
		return nil
	}

	switch result.Kind {
	case "reload":
		notice := m.Notice
		tone := m.NoticeTone
		var snap Snapshot
		switch v := result.Value.(type) {
		case reloadResult:
			snap = v.Snapshot
		case Snapshot:
			snap = v
		}
		m.Data = snap
		m.Loaded = true
		m.LoadError = ""
		m.AuthReason = ""
		if m.Mode == "unauthenticated" {
			m.Mode = "list"
		}
		if m.Data.Book.Setup == nil {
			if m.canSetupBook() {
				m.Notice = "Enter your business details to create your book."
				m.NoticeTone = ""
				return m.openForm(m.setupForm(), 0)
			}
			m.Form = nil
			m.Mode = "list"
			m.Notice = ""
			m.NoticeTone = ""
			return nil
		}
		m.AsOf = m.Data.Reports.AsOf
		if !m.TxViewChosen {
			if len(m.Data.Inbox.Items) > 0 {
				m.TxView = txForReview
			} else if len(m.Data.Drafts.Drafts) > 0 {
				m.TxView = txDrafts
			}
		}
		m.clampAll()
		m.Notice = ""
		m.NoticeTone = ""
		if strings.HasPrefix(notice, "Recorded") || strings.HasPrefix(notice, "Accepted") || strings.HasPrefix(notice, "Categorized") || strings.HasPrefix(notice, "REJECTED") {
			m.Notice = notice
			m.NoticeTone = tone
		}
	case "refresh-inbox":
		m.Data.Inbox = result.Value.(api.InboxPage)
		m.Data.InboxOK = true
		m.clamp()
	case "refresh-journal":
		m.Data.Journal = result.Value.(api.JournalPage)
		m.clamp()
	case "refresh-drafts":
		m.Data.Drafts = result.Value.(api.DraftPage)
		m.clamp()
	case "refresh-inbox-drafts":
		res := result.Value.(inboxDraftsRefreshResult)
		if res.InboxOK {
			m.Data.Inbox = res.Inbox
			m.Data.InboxOK = true
		}
		m.Data.Drafts = res.Drafts
		m.clamp()
	case "refresh-reports":
		res := result.Value.(reportsRefreshResult)
		m.Data.Reports = res.Reports
		m.Data.CashFlow = res.CashFlow
		m.AsOf = res.Reports.AsOf
		m.ReportScroll = 0
		m.clamp()
	case "inbox-accepted":
		report := result.Value.(api.InboxActionReport)
		m.Mode = "list"
		m.DetailInboxItem = nil
		acceptPosts := m.Data.Book.Settings != nil && m.Data.Book.Settings.AcceptMode == "post"
		if report.Applied > 0 {
			if acceptPosts {
				m.Notice = fmt.Sprintf("Accepted and posted %d transaction(s).", report.Applied)
				m.NoticeTone = "ok"
				return m.reload()
			}
			m.Notice = fmt.Sprintf("Accepted %d transaction(s) into drafts. Posted balances unchanged.", report.Applied)
			m.NoticeTone = "ok"
		} else if report.Failed > 0 {
			m.Notice = "Could not accept this suggestion. Press i to inspect."
			m.NoticeTone = "error"
		} else {
			m.Notice = "No changes applied."
			m.NoticeTone = ""
		}
		return m.refreshInboxAndDrafts()
	case "inbox-categorized":
		report := result.Value.(api.InboxActionReport)
		m.Mode = "list"
		m.Form = nil
		m.DetailInboxItem = nil
		acceptPosts := m.Data.Book.Settings != nil && m.Data.Book.Settings.AcceptMode == "post"
		if report.Applied > 0 {
			if acceptPosts {
				m.Notice = fmt.Sprintf("Categorized and posted %d transaction(s).", report.Applied)
				m.NoticeTone = "ok"
				return m.reload()
			}
			m.Notice = fmt.Sprintf("Categorized %d transaction(s) into drafts. Posted balances unchanged.", report.Applied)
			m.NoticeTone = "ok"
		} else if report.Failed > 0 {
			m.Notice = "Could not categorize this transaction. Press i to inspect."
			m.NoticeTone = "error"
		} else {
			m.Notice = "No changes applied."
			m.NoticeTone = ""
		}
		return m.refreshInboxAndDrafts()
	case "inbox-excluded":
		report := result.Value.(api.InboxActionReport)
		m.Mode = "list"
		m.Form = nil
		m.DetailInboxItem = nil
		if report.Applied > 0 {
			m.Notice = fmt.Sprintf("Excluded %d transaction(s).", report.Applied)
			m.NoticeTone = "ok"
		} else if report.Failed > 0 {
			m.Notice = "Could not exclude this transaction. Press i to inspect."
			m.NoticeTone = "error"
		} else {
			m.Notice = "No changes applied."
			m.NoticeTone = ""
		}
		return m.refreshInboxAndDrafts()
	case "configured":
		m.Mode = "list"
		m.Form = nil
		m.Area = areaHome
		return m.reload()
	case "saved":
		draft := result.Value.(api.SavedDraft)
		review := m.Form != nil && m.Form.ReviewAfterSave
		focus := 0
		backMode := "list"
		if m.Form != nil {
			focus = m.Form.Focus
			if m.Form.BackMode != "" {
				backMode = m.Form.BackMode
			}
		}
		m.syncTheme()
		f := journalFormStyled(draft.Data, draft.ID, draft.Version, m.Theme.TextInputStyles())
		f.BackMode = backMode
		m.Notice = fmt.Sprintf("Draft saved (v%d). Posted balances unchanged.", draft.Version)
		m.NoticeTone = "ok"
		if review {
			f.setWidth(m.Width)
			m.Form = f
			m.Form.focus(min(focus, len(f.Fields)-1))
			return m.prepareDraft()
		}
		return m.openForm(f, min(focus, len(f.Fields)-1))
	case "recovered":
		draft := result.Value.(api.SavedDraft)
		m.Plan = nil
		m.DraftReadStatus = "draft"
		m.DraftPostingOperationID = ""
		m.Notice = fmt.Sprintf("Recovered draft (v%d). Review a new plan before posting.", draft.Version)
		m.NoticeTone = "ok"
		m.syncTheme()
		f := journalFormStyled(draft.Data, draft.ID, draft.Version, m.Theme.TextInputStyles())
		f.BackMode = "list"
		return m.openForm(f, 0)
	case "plan":
		plan := result.Value.(api.PreparedOperation)
		m.Plan = &plan
		m.LastOperationID = plan.PlanID
		m.Mode = "review"
		m.Detail.SetContent(m.planContent(plan))
		m.Detail.GotoTop()
		if plan.Valid {
			m.Notice = "Review exact effects. Enter commits this plan; Esc returns to edit."
			m.NoticeTone = ""
		} else {
			m.Notice = "This plan is invalid and cannot be committed. Esc returns to edit."
			m.NoticeTone = "error"
		}
	case "receipt":
		receipt := result.Value.(api.MutationReceipt)
		m.Mode = "list"
		m.Form = nil
		m.Plan = nil
		m.LastOperationID = receipt.OperationID
		disp := strings.ToUpper(receipt.Disposition)
		if disp == "COMMITTED" {
			m.Notice = "Recorded to the ledger."
			m.NoticeTone = "ok"
		} else {
			msg := disp
			if len(receipt.Problems) > 0 {
				msg += "  " + receipt.Problems[0].Message
			} else if len(receipt.Diagnostics) > 0 {
				msg += "  " + receipt.Diagnostics[0]
			} else {
				msg += "  Press i to inspect details."
			}
			m.Notice = msg
			m.NoticeTone = "error"
		}
		return m.reload()
	case "entry":
		entry := result.Value.(api.JournalEntry)
		m.detail("Posted journal", m.entryContent(entry))
		m.DetailJournalID = entry.ID
		entryCopy := entry
		m.DetailEntry = &entryCopy
	case "activity":
		activity := result.Value.(api.AccountActivity)
		m.Data.Activity = &activity
		m.Area = areaAccounts
		m.ActivityCursor = 0
		m.Mode = "list"
		m.Notice = ""
		m.NoticeTone = ""
	case "source":
		source := result.Value.(api.SourceRecord)
		m.detail("Source event", m.sourceContent(source))
		m.LastDetailRaw = jsonText(mustJSON(source))
	case "status":
		status := result.Value.(api.OperationStatus)
		m.detail("Operation status", m.operationStatusContent(status))
		m.LastDetailRaw = jsonText(mustJSON(status))
		m.Notice = "Status reflects the server's retained disposition."
		m.NoticeTone = ""
	case "resume":
		response := result.Value.(api.Response)
		var plan api.PreparedOperation
		_ = json.Unmarshal(response.Data, &plan)
		if plan.Disposition == "prepared" {
			m.Plan = &plan
			m.Mode = "review"
			m.Detail.SetContent(m.planContent(plan))
			m.Detail.GotoTop()
			m.Notice = "Original preparation recovered. Review before commit."
			m.NoticeTone = ""
			return nil
		}
		var receipt api.MutationReceipt
		_ = json.Unmarshal(response.Data, &receipt)
		if receipt.Disposition == "committed" || receipt.Disposition == "rejected" {
			return m.response(Result{Epoch: m.Epoch, Kind: "receipt", Value: receipt})
		}
		m.Mode = "list"
		m.Form = nil
		m.Plan = nil
		m.DraftReadStatus = ""
		m.DraftPostingOperationID = ""
		m.detail("Recovered application result", m.resumedResultContent(response.Data))
		m.LastDetailRaw = jsonText(response.Data)
		m.Notice = "Original request completed; refreshing book state."
		m.NoticeTone = ""
		return m.reload()
	case "discarded":
		m.Mode = "list"
		m.Notice = "Draft discarded. Posted balances unchanged."
		m.NoticeTone = ""
		return m.reload()
	}
	return nil
}

func (m *Model) Update(message tea.Msg) (tea.Model, tea.Cmd) {
	switch msg := message.(type) {
	case tea.BackgroundColorMsg:
		m.IsDark = msg.IsDark()
		m.syncTheme()
		return m, nil
	case spinner.TickMsg:
		if !m.Busy {
			return m, nil
		}
		var cmd tea.Cmd
		m.Spinner, cmd = m.Spinner.Update(msg)
		return m, cmd
	case Result:
		return m, m.response(msg)
	case tea.WindowSizeMsg:
		m.Width = msg.Width
		m.Height = msg.Height
		m.Help.SetWidth(max(10, m.Width-2))
		m.Detail.SetWidth(max(1, m.Width-4))
		m.Detail.SetHeight(max(1, m.Height-7))
		if m.Form != nil {
			m.Form.setWidth(m.Width)
		}
		if m.Picker != nil {
			m.Picker.Search.SetWidth(max(5, m.Width-12))
		}
		m.HomeScroll = min(m.HomeScroll, m.homeMaxScroll())
		m.ReportScroll = min(m.ReportScroll, m.reportMaxScroll())
		return m, nil
	case tea.MouseWheelMsg:
		return m, m.handleMouseWheel(msg)
	case tea.KeyPressMsg:
		if key.Matches(msg, m.Keys.ForceQuit) {
			return m, m.quit()
		}
		if key.Matches(msg, m.Keys.HelpForm) && !m.Busy {
			m.openHelp()
			return m, nil
		}
		if msg.String() == "f2" && !m.Busy && m.LastError != "" {
			m.detail("Application error", safe(m.LastError))
			return m, nil
		}
		if m.Busy {
			if !m.ActiveWrite && key.Matches(msg, m.Keys.Quit) {
				return m, m.quit()
			}
			if key.Matches(msg, m.Keys.Back) {
				if m.Cancel != nil {
					m.Cancel()
					m.Cancel = nil
				}
				m.Epoch++
				m.Busy = false
				m.BusyLabel = ""
				if m.ActiveWrite {
					m.RecoverMode = m.Mode
					m.Mode = "recovery"
					m.Notice = "Stopped waiting. The write may be unresolved; inspect or resume its original identity."
					m.NoticeTone = "attention"
				} else {
					m.Notice = "Stopped waiting for a read. Press r to retry."
					m.NoticeTone = ""
				}
			}
			return m, nil
		}
		if m.Mode == "unauthenticated" {
			switch {
			case key.Matches(msg, m.Keys.Quit):
				return m, m.quit()
			case key.Matches(msg, m.Keys.Refresh):
				return m, m.reloadWithClientRefresh()
			case key.Matches(msg, m.Keys.Errors) && m.LastError != "":
				m.detail("Application error", safe(m.LastError))
			case key.Matches(msg, m.Keys.Help):
				m.openHelp()
			}
			return m, nil
		}
		if m.Mode == "recovery" {
			switch {
			case key.Matches(msg, m.Keys.OpStatus):
				return m, m.statusForm()
			case key.Matches(msg, m.Keys.Resume):
				return m, m.resume()
			case key.Matches(msg, m.Keys.Back):
				m.Mode = m.RecoverMode
				if m.Mode == "" {
					m.Mode = "list"
				}
			case key.Matches(msg, m.Keys.Quit):
				return m, m.quit()
			}
			return m, nil
		}
		if m.Mode == "picker" {
			return m, m.pickerKey(msg)
		}
		if m.Mode == "form" {
			return m, m.formKey(msg)
		}
		if m.Mode == "review" {
			switch {
			case key.Matches(msg, m.Keys.Commit):
				return m, m.commit()
			case key.Matches(msg, m.Keys.Back):
				m.Mode = "form"
				if m.Form == nil {
					m.Mode = "list"
				}
				return m, nil
			case key.Matches(msg, m.Keys.Errors) && m.LastError != "":
				m.detail("Application error", safe(m.LastError))
				return m, nil
			}
			var scroll tea.Cmd
			m.Detail, scroll = m.Detail.Update(message)
			return m, scroll
		}
		if m.Mode == "leave" {
			if key.Matches(msg, m.Keys.ConfirmYes) {
				back := "list"
				if m.Form != nil && m.Form.BackMode != "" && m.Form.BackMode != "form" && m.Form.BackMode != "leave" {
					back = m.Form.BackMode
				}
				m.Mode = back
				m.Form = nil
				return m, nil
			}
			if key.Matches(msg, m.Keys.ConfirmNo) {
				m.Mode = "form"
			}
			return m, nil
		}
		if m.Mode == "discard" {
			if key.Matches(msg, m.Keys.ConfirmYes) {
				return m, m.discard()
			}
			if key.Matches(msg, m.Keys.ConfirmNo) {
				m.Mode = "list"
			}
			return m, nil
		}
		if m.Mode == "help" {
			switch {
			case key.Matches(msg, m.Keys.Back), key.Matches(msg, m.Keys.Help):
				m.closeOverlay()
				return m, nil
			case key.Matches(msg, m.Keys.Quit):
				return m, m.quit()
			}
			var cmd tea.Cmd
			m.Detail, cmd = m.Detail.Update(message)
			return m, cmd
		}
		if m.Mode == "detail" {
			switch {
			case key.Matches(msg, m.Keys.Back):
				m.closeOverlay()
				return m, nil
			case key.Matches(msg, m.Keys.Resume) && m.canInspectOperation():
				return m, m.resume()
			case key.Matches(msg, m.Keys.RecoverDraft):
				return m, m.recoverDraft()
			case key.Matches(msg, m.Keys.Accept) && m.DetailInboxItem != nil && m.DetailInboxItem.Suggestion != nil && m.can("draft"):
				return m, m.acceptInboxItem(m.DetailInboxItem)
			case key.Matches(msg, m.Keys.Categorize) && m.DetailInboxItem != nil && m.can("draft"):
				return m, m.openForm(m.categorizeInboxForm(*m.DetailInboxItem), 0)
			case key.Matches(msg, m.Keys.Exclude) && m.DetailInboxItem != nil && m.can("draft"):
				return m, m.openForm(m.excludeInboxForm(*m.DetailInboxItem), 0)
			case key.Matches(msg, m.Keys.Reverse):
				if m.DetailJournalID != "" && m.can("correct") {
					return m, m.reverseForm(m.DetailJournalID)
				}
			case key.Matches(msg, m.Keys.OpStatus) && m.canInspectOperation():
				return m, m.statusForm()
			case key.Matches(msg, m.Keys.Inspect) && m.DetailTitle != "Inspect":
				m.detail("Inspect", m.inspectContent())
				return m, nil
			case key.Matches(msg, m.Keys.Help):
				m.openHelp()
				return m, nil
			case key.Matches(msg, m.Keys.Quit):
				return m, m.quit()
			}
			var cmd tea.Cmd
			m.Detail, cmd = m.Detail.Update(message)
			return m, cmd
		}
		if m.Mode == "periods" {
			switch {
			case key.Matches(msg, m.Keys.Back):
				m.Mode = "list"
			case key.Matches(msg, m.Keys.Quit):
				return m, m.quit()
			case key.Matches(msg, m.Keys.Help):
				m.openHelp()
			case key.Matches(msg, m.Keys.Errors) && m.LastError != "":
				m.detail("Application error", safe(m.LastError))
			case key.Matches(msg, m.Keys.Inspect):
				m.detail("Inspect", m.inspectContent())
			case key.Matches(msg, m.Keys.Up):
				m.PeriodCursor = max(0, m.PeriodCursor-1)
			case key.Matches(msg, m.Keys.Down):
				m.PeriodCursor = min(max(0, len(m.Data.Periods.Periods)-1), m.PeriodCursor+1)
			case key.Matches(msg, m.Keys.PageUp):
				step := max(1, m.bodyAvailable()-2)
				m.PeriodCursor = max(0, m.PeriodCursor-step)
			case key.Matches(msg, m.Keys.PageDown):
				step := max(1, m.bodyAvailable()-2)
				m.PeriodCursor = min(max(0, len(m.Data.Periods.Periods)-1), m.PeriodCursor+step)
			case key.Matches(msg, m.Keys.Open):
				if m.can("close") && len(m.Data.Periods.Periods) > 0 {
					idx := min(max(0, m.PeriodCursor), len(m.Data.Periods.Periods)-1)
					return m, m.periodForm(m.Data.Periods.Periods[idx])
				}
			case key.Matches(msg, m.Keys.Refresh):
				return m, m.reload()
			}
			return m, nil
		}

		// Primary list mode across the 4 places.
		return m, m.listKey(msg)
	case tea.PasteMsg:
		if m.Mode == "form" && m.Form != nil {
			if m.Form.sourceFieldReadOnly() {
				m.Notice = "Original source facts are retained. Ctrl+g inspects the source."
				m.NoticeTone = ""
				return m, nil
			}
			f := &m.Form.Fields[m.Form.Focus]
			var cmd tea.Cmd
			f.Input, cmd = f.Input.Update(tea.PasteMsg{Content: safe(msg.Content)})
			m.Form.Dirty = true
			return m, cmd
		}
		if m.Mode == "picker" && m.Picker != nil {
			var cmd tea.Cmd
			m.Picker.Search, cmd = m.Picker.Search.Update(tea.PasteMsg{Content: safe(msg.Content)})
			m.Picker.Cursor = 0
			return m, cmd
		}
	}
	if m.Mode == "form" && m.Form != nil {
		var cmd tea.Cmd
		f := &m.Form.Fields[m.Form.Focus]
		f.Input, cmd = f.Input.Update(message)
		return m, cmd
	}
	if m.Mode == "picker" && m.Picker != nil {
		var cmd tea.Cmd
		m.Picker.Search, cmd = m.Picker.Search.Update(message)
		return m, cmd
	}
	return m, nil
}

func (m *Model) handleMouseWheel(msg tea.MouseWheelMsg) tea.Cmd {
	if m.Busy {
		return nil
	}
	mouse := msg.Mouse()
	if m.Mode == "detail" || m.Mode == "help" || m.Mode == "review" {
		var cmd tea.Cmd
		m.Detail, cmd = m.Detail.Update(msg)
		return cmd
	}
	delta := 0
	switch mouse.Button {
	case tea.MouseWheelUp:
		delta = -1
	case tea.MouseWheelDown:
		delta = 1
	default:
		return nil
	}
	if m.Mode == "picker" && m.Picker != nil {
		choices := m.pickerChoices()
		m.Picker.Cursor = min(max(0, len(choices)-1), max(0, m.Picker.Cursor+delta))
		return nil
	}
	if m.Mode == "periods" {
		m.PeriodCursor = min(max(0, len(m.Data.Periods.Periods)-1), max(0, m.PeriodCursor+delta))
		return nil
	}
	if m.Mode == "list" {
		m.moveCursor(delta)
	}
	return nil
}

func (m *Model) switchArea(area int) {
	if area < 0 || area >= areaCount {
		return
	}
	m.Area = area
	m.HomeScroll = 0
	m.ReportScroll = 0
	m.clamp()
}

func (m *Model) moveCursor(delta int) {
	if m.Area == areaAccounts && m.Data.Activity != nil {
		m.ActivityCursor = min(max(0, len(m.Data.Activity.Rows)-1), max(0, m.ActivityCursor+delta))
		return
	}
	if m.Area == areaHome {
		m.moveHomeCursor(delta)
		return
	}
	if m.Area == areaReports {
		m.moveReportCursor(delta)
		return
	}
	m.Cursor[m.Area] = max(0, m.Cursor[m.Area]+delta)
	m.clamp()
}

func (m *Model) moveHomeCursor(delta int) {
	count := m.rowCount()
	avail := m.bodyAvailable()
	lines, _ := m.homeBodyLines()
	maxScroll := max(0, len(lines)-avail)
	if delta > 0 {
		if count > 0 && m.Cursor[areaHome] < count-1 {
			m.Cursor[areaHome]++
			_, selLine := m.homeBodyLines()
			if selLine >= 0 {
				limit := avail
				if m.HomeScroll < maxScroll && avail >= 2 {
					limit = avail - 1
				}
				if selLine >= m.HomeScroll+limit {
					m.HomeScroll = min(maxScroll, selLine-avail+2)
				}
			}
		} else {
			m.HomeScroll = min(maxScroll, m.HomeScroll+delta)
		}
	} else if delta < 0 {
		if count > 0 && m.Cursor[areaHome] > 0 {
			m.Cursor[areaHome]--
			if m.Cursor[areaHome] == 0 {
				m.HomeScroll = 0
			} else if _, selLine := m.homeBodyLines(); selLine >= 0 && selLine < m.HomeScroll {
				m.HomeScroll = selLine
			}
		} else {
			m.HomeScroll = max(0, m.HomeScroll+delta)
		}
	}
	m.HomeScroll = min(maxScroll, max(0, m.HomeScroll))
}

func (m *Model) moveReportCursor(delta int) {
	count := m.rowCount()
	pinned, scrollable, _ := m.reportBodyParts()
	scrollAvail := max(1, m.bodyAvailable()-len(pinned))
	maxScroll := max(0, len(scrollable)-scrollAvail)
	if delta > 0 {
		if count > 0 && m.Cursor[areaReports] < count-1 {
			m.Cursor[areaReports]++
			_, _, selLine := m.reportBodyParts()
			if selLine >= 0 {
				limit := scrollAvail
				if m.ReportScroll < maxScroll && scrollAvail >= 2 {
					limit = scrollAvail - 1
				}
				if selLine >= m.ReportScroll+limit {
					m.ReportScroll = min(maxScroll, selLine-scrollAvail+2)
				}
			}
		} else {
			m.ReportScroll = min(maxScroll, m.ReportScroll+delta)
		}
	} else if delta < 0 {
		if count > 0 && m.Cursor[areaReports] > 0 {
			_, _, curSel := m.reportBodyParts()
			if m.ReportScroll > 0 && curSel >= 0 && curSel < m.ReportScroll {
				m.ReportScroll = max(0, m.ReportScroll+delta)
			} else {
				m.Cursor[areaReports]--
				if m.Cursor[areaReports] == 0 {
					m.ReportScroll = 0
				} else if _, _, selLine := m.reportBodyParts(); selLine >= 0 && selLine < m.ReportScroll {
					m.ReportScroll = selLine
				}
			}
		} else {
			m.ReportScroll = max(0, m.ReportScroll+delta)
		}
	}
	m.ReportScroll = min(maxScroll, max(0, m.ReportScroll))
}

func (m *Model) pageScroll(dir int) {
	avail := m.bodyAvailable()
	step := max(1, avail-2)
	switch m.Area {
	case areaHome:
		maxScroll := m.homeMaxScroll()
		m.HomeScroll = min(maxScroll, max(0, m.HomeScroll+dir*step))
		if count := m.rowCount(); count > 0 {
			m.Cursor[areaHome] = min(count-1, max(0, m.Cursor[areaHome]+dir*step))
		}
	case areaReports:
		pinned, scrollable, _ := m.reportBodyParts()
		scrollAvail := max(1, avail-len(pinned))
		maxScroll := max(0, len(scrollable)-scrollAvail)
		repStep := max(1, scrollAvail-2)
		m.ReportScroll = min(maxScroll, max(0, m.ReportScroll+dir*repStep))
		if count := m.rowCount(); count > 0 {
			m.Cursor[areaReports] = min(count-1, max(0, m.Cursor[areaReports]+dir*repStep))
		}
	case areaAccounts:
		if m.Data.Activity != nil {
			m.ActivityCursor = min(max(0, len(m.Data.Activity.Rows)-1), max(0, m.ActivityCursor+dir*step))
		} else {
			m.Cursor[areaAccounts] = min(max(0, m.rowCount()-1), max(0, m.Cursor[areaAccounts]+dir*step))
		}
	case areaTransactions:
		m.Cursor[areaTransactions] = min(max(0, m.rowCount()-1), max(0, m.Cursor[areaTransactions]+dir*step))
	}
}

func (m *Model) listKey(msg tea.KeyPressMsg) tea.Cmd {
	switch {
	case key.Matches(msg, m.Keys.Quit):
		return m.quit()
	case key.Matches(msg, m.Keys.Help):
		m.openHelp()
		return nil
	case key.Matches(msg, m.Keys.Errors) && m.LastError != "":
		m.detail("Application error", safe(m.LastError))
		return nil
	case key.Matches(msg, m.Keys.Inspect):
		m.detail("Inspect", m.inspectContent())
		return nil
	case key.Matches(msg, m.Keys.Periods) && m.Data.Book.Setup != nil:
		m.Mode = "periods"
		m.PeriodCursor = min(max(0, m.PeriodCursor), max(0, len(m.Data.Periods.Periods)-1))
		return nil
	case key.Matches(msg, m.Keys.Place1):
		m.switchArea(areaHome)
		return nil
	case key.Matches(msg, m.Keys.Place2):
		m.switchArea(areaTransactions)
		return nil
	case key.Matches(msg, m.Keys.Place3):
		m.switchArea(areaAccounts)
		return nil
	case key.Matches(msg, m.Keys.Place4):
		m.switchArea(areaReports)
		return nil
	case key.Matches(msg, m.Keys.NextPlace):
		m.switchArea((m.Area + 1) % areaCount)
		return nil
	case key.Matches(msg, m.Keys.PrevPlace):
		m.switchArea((m.Area + areaCount - 1) % areaCount)
		return nil
	case key.Matches(msg, m.Keys.Up):
		m.moveCursor(-1)
		return nil
	case key.Matches(msg, m.Keys.Down):
		m.moveCursor(1)
		return nil
	case key.Matches(msg, m.Keys.PageUp):
		m.pageScroll(-1)
		return nil
	case key.Matches(msg, m.Keys.PageDown):
		m.pageScroll(1)
		return nil
	case key.Matches(msg, m.Keys.HomeKey):
		if m.Area == areaAccounts && m.Data.Activity != nil {
			m.ActivityCursor = 0
		} else {
			m.Cursor[m.Area] = 0
			if m.Area == areaHome {
				m.HomeScroll = 0
			} else if m.Area == areaReports {
				m.ReportScroll = 0
			}
		}
		return nil
	case key.Matches(msg, m.Keys.EndKey):
		if m.Area == areaAccounts && m.Data.Activity != nil {
			m.ActivityCursor = max(0, len(m.Data.Activity.Rows)-1)
		} else {
			m.Cursor[m.Area] = max(0, m.rowCount()-1)
			if m.Area == areaHome {
				m.HomeScroll = m.homeMaxScroll()
			} else if m.Area == areaReports {
				m.ReportScroll = m.reportMaxScroll()
			}
		}
		return nil
	case key.Matches(msg, m.Keys.Open):
		return m.openSelected()
	}

	if m.Data.Book.Setup == nil {
		if key.Matches(msg, m.Keys.Refresh) {
			if !m.Loaded {
				return m.reloadWithClientRefresh()
			}
			return m.reload()
		}
		return nil
	}

	if key.Matches(msg, m.Keys.Refresh) {
		switch m.Area {
		case areaAccounts:
			if m.Data.Activity != nil {
				return m.activity(m.Data.Activity.Account.ID, m.Data.Activity.Page)
			}
			m.Revision = nil
			return m.reload()
		case areaReports:
			m.Revision = nil
			return m.refreshReports()
		default:
			m.Revision = nil
			return m.reload()
		}
	}

	switch m.Area {
	case areaHome:
		return nil
	case areaTransactions:
		switch {
		case key.Matches(msg, m.Keys.NextView):
			m.TxView = (m.TxView + 1) % txViewCount
			m.TxViewChosen = true
			m.Cursor[areaTransactions] = 0
			return nil
		case key.Matches(msg, m.Keys.PrevView):
			m.TxView = (m.TxView + txViewCount - 1) % txViewCount
			m.TxViewChosen = true
			m.Cursor[areaTransactions] = 0
			return nil
		case key.Matches(msg, m.Keys.Accept) && m.TxView == txForReview:
			return m.acceptSelectedInbox()
		case key.Matches(msg, m.Keys.Categorize) && m.TxView == txForReview:
			if !m.can("draft") {
				m.Notice = "Read-only access cannot categorize transactions."
				m.NoticeTone = "attention"
				return nil
			}
			if item := m.selectedInboxItem(); item != nil {
				return m.openForm(m.categorizeInboxForm(*item), 0)
			}
			return nil
		case key.Matches(msg, m.Keys.Exclude) && m.TxView == txForReview:
			if !m.can("draft") {
				m.Notice = "Read-only access cannot exclude transactions."
				m.NoticeTone = "attention"
				return nil
			}
			if item := m.selectedInboxItem(); item != nil {
				return m.openForm(m.excludeInboxForm(*item), 0)
			}
			return nil
		case key.Matches(msg, m.Keys.New):
			if !m.can("draft") {
				m.Notice = "Read-only access cannot create drafts."
				m.NoticeTone = "attention"
				return nil
			}
			return m.newJournal(nil)
		case key.Matches(msg, m.Keys.Discard) && m.TxView == txDrafts && len(m.Data.Drafts.Drafts) > 0:
			if !m.can("draft") {
				return nil
			}
			m.Mode = "discard"
			return nil
		case key.Matches(msg, m.Keys.Reverse) && m.TxView == txPosted && len(m.Data.Journal.Entries) > 0:
			if !m.can("correct") {
				return nil
			}
			idx := min(max(0, m.Cursor[areaTransactions]), len(m.Data.Journal.Entries)-1)
			return m.reverseForm(m.Data.Journal.Entries[idx].ID)
		case key.Matches(msg, m.Keys.Filter) && m.TxView == txPosted:
			m.syncTheme()
			f := &Form{
				Kind:   "search",
				Title:  "Filter posted transactions",
				Fields: []Field{m.field("Reference or text", "input.text", m.JournalSearch, 200)},
			}
			return m.openForm(f, 0)
		case key.Matches(msg, m.Keys.PrevPage):
			return m.page(-1)
		case key.Matches(msg, m.Keys.NextPage):
			return m.page(1)
		}
	case areaAccounts:
		if m.Data.Activity != nil {
			switch {
			case key.Matches(msg, m.Keys.BackToChart):
				m.Data.Activity = nil
				m.ActivityCursor = 0
				return nil
			case key.Matches(msg, m.Keys.Filter):
				return m.rangeForm()
			case key.Matches(msg, m.Keys.PrevPage):
				return m.page(-1)
			case key.Matches(msg, m.Keys.NextPage):
				return m.page(1)
			}
			return nil
		}
		switch {
		case key.Matches(msg, m.Keys.NextGroup):
			m.AccountGroup = (m.AccountGroup + 1) % groupCount
			m.Cursor[areaAccounts] = 0
			return nil
		case key.Matches(msg, m.Keys.PrevGroup):
			m.AccountGroup = (m.AccountGroup + groupCount - 1) % groupCount
			m.Cursor[areaAccounts] = 0
			return nil
		case key.Matches(msg, m.Keys.New):
			if !m.can("configure") {
				return nil
			}
			return m.accountForm(nil, false)
		case key.Matches(msg, m.Keys.ChangeAccount):
			if !m.can("configure") {
				return nil
			}
			if account := m.selectedAccount(); account != nil {
				return m.accountForm(account, false)
			}
		case key.Matches(msg, m.Keys.CloseAccount):
			if !m.can("configure") {
				return nil
			}
			if account := m.selectedAccount(); account != nil {
				return m.accountForm(account, true)
			}
		case key.Matches(msg, m.Keys.Filter):
			m.syncTheme()
			f := &Form{
				Kind:   "account-search",
				Title:  "Find an account",
				Fields: []Field{m.field("Code or name", "", m.AccountSearch, 200)},
			}
			return m.openForm(f, 0)
		}
	case areaReports:
		switch {
		case key.Matches(msg, m.Keys.NextStatement):
			m.Statement = (m.Statement + 1) % stmtCount
			m.Cursor[areaReports] = 0
			m.ReportScroll = 0
			return nil
		case key.Matches(msg, m.Keys.PrevStatement):
			m.Statement = (m.Statement + stmtCount - 1) % stmtCount
			m.Cursor[areaReports] = 0
			m.ReportScroll = 0
			return nil
		case key.Matches(msg, m.Keys.NextPeriod):
			return m.cycleReportPeriod(1)
		case key.Matches(msg, m.Keys.PrevPeriod):
			return m.cycleReportPeriod(-1)
		case key.Matches(msg, m.Keys.CustomDate):
			return m.dateForm()
		}
	}
	return nil
}

func (m *Model) cycleReportPeriod(delta int) tea.Cmd {
	const presetCount = 3 // This year, This month, Last month
	cur := m.ReportPeriod
	if cur >= presetCount {
		cur = periodThisYear
	}
	next := (cur + delta + presetCount) % presetCount
	m.ReportPeriod = next
	from, asOf := reportPeriodRange(next, m.Data.Book.Setup, nil, "", m.now())
	m.ReportFrom = from
	m.AsOf = asOf
	m.Cursor[areaReports] = 0
	m.ReportScroll = 0
	return m.refreshReports()
}

func (m *Model) formKey(msg tea.KeyPressMsg) tea.Cmd {
	f := m.Form
	if f == nil {
		return nil
	}
	switch {
	case key.Matches(msg, m.Keys.Back):
		if f.Dirty {
			m.Mode = "leave"
		} else {
			back := f.BackMode
			if back == "" || back == "form" || back == "leave" {
				back = "list"
			}
			m.Mode = back
			m.Form = nil
		}
		return nil
	case key.Matches(msg, m.Keys.NextField):
		return f.focus(f.Focus + 1)
	case key.Matches(msg, m.Keys.PrevField):
		return f.focus(f.Focus - 1)
	case key.Matches(msg, m.Keys.Save):
		if f.Kind == "journal" {
			return m.saveDraft(false)
		}
		return m.submitForm()
	case key.Matches(msg, m.Keys.Submit):
		return m.submitForm()
	case key.Matches(msg, m.Keys.Enter):
		if f.Focus == len(f.Fields)-1 {
			return m.submitForm()
		}
		return f.focus(f.Focus + 1)
	case key.Matches(msg, m.Keys.AddLine):
		if f.Kind == "journal" && len(f.Fields) < journalHeaderFields+300 {
			m.syncTheme()
			f.addLineStyled("", "", "", m.Theme.TextInputStyles())
			f.setWidth(m.Width)
			f.Dirty = true
			return f.focus(len(f.Fields) - 3)
		}
		return nil
	case key.Matches(msg, m.Keys.RemoveLine):
		if f.Kind == "journal" && len(f.Fields) > journalHeaderFields+6 {
			line := max(0, (f.Focus-journalHeaderFields)/3)
			at := journalHeaderFields + line*3
			f.removeLine(line)
			f.Dirty = true
			return f.focus(min(at, len(f.Fields)-1))
		}
		return nil
	case key.Matches(msg, m.Keys.Source):
		if f.Kind == "journal" && f.value(3) != "" {
			client, id := m.Client, f.value(3)
			return m.taskWithLabel("source", "", "Loading source event", func(ctx context.Context) (any, error) {
				return client.SourcesGet(ctx, api.SourceGetInput{SourceID: id}, "")
			})
		}
		return nil
	case key.Matches(msg, m.Keys.Picker):
		return m.openPicker()
	}
	if f.sourceFieldReadOnly() {
		m.Notice = "Original source facts are retained. Ctrl+g inspects the source."
		m.NoticeTone = ""
		return nil
	}
	before := f.Fields[f.Focus].Input.Value()
	var cmd tea.Cmd
	f.Fields[f.Focus].Input, cmd = f.Fields[f.Focus].Input.Update(msg)
	if before != f.Fields[f.Focus].Input.Value() {
		f.Dirty = true
	}
	return cmd
}

func (m *Model) openPicker() tea.Cmd {
	f := m.Form
	if f == nil {
		return nil
	}
	target := f.Focus
	choices := []Choice{}
	if (f.Kind == "journal" && target >= journalHeaderFields) || (f.Kind == "inbox-categorize" && target == 0) {
		if f.Kind == "journal" {
			target = journalHeaderFields + ((target-journalHeaderFields)/3)*3
		}
		for _, account := range m.Data.Accounts.Accounts {
			choices = append(choices, Choice{ID: account.ID, Label: account.Code + "  " + account.Name, Disabled: account.ClosedOn != nil})
		}
	} else {
		for _, value := range f.Fields[target].Choices {
			choices = append(choices, Choice{ID: value, Label: value})
		}
	}
	if len(choices) == 0 {
		m.Notice = "This field has no picker. Enter its exact value."
		m.NoticeTone = ""
		return nil
	}
	m.syncTheme()
	search := textinput.New()
	search.Prompt = "Search: "
	search.CharLimit = 200
	search.SetVirtualCursor(false)
	search.SetWidth(max(10, m.Width-12))
	search.SetStyles(m.Theme.TextInputStyles())
	m.Picker = &Picker{Search: search, Choices: choices, Target: target}
	m.Mode = "picker"
	return m.Picker.Search.Focus()
}

func (m *Model) pickerChoices() []Choice {
	if m.Picker == nil {
		return nil
	}
	query := strings.ToLower(m.Picker.Search.Value())
	choices := []Choice{}
	for _, choice := range m.Picker.Choices {
		if strings.Contains(strings.ToLower(choice.ID+" "+choice.Label), query) {
			choices = append(choices, choice)
		}
	}
	return choices
}

func (m *Model) pickerKey(msg tea.KeyPressMsg) tea.Cmd {
	choices := m.pickerChoices()
	picker := m.Picker
	switch msg.String() {
	case "esc":
		m.Mode = "form"
		return m.Form.focus(m.Form.Focus)
	case "up":
		picker.Cursor = max(0, picker.Cursor-1)
		return nil
	case "down":
		picker.Cursor = min(max(0, len(choices)-1), picker.Cursor+1)
		return nil
	case "enter":
		if len(choices) > 0 {
			choice := choices[min(picker.Cursor, len(choices)-1)]
			if choice.Disabled {
				m.Notice = "Closed account cannot be selected."
				m.NoticeTone = "error"
				return nil
			}
			m.Form.Fields[picker.Target].Input.SetValue(choice.ID)
			m.Form.Dirty = true
			m.Mode = "form"
			return m.Form.focus(min(picker.Target+1, len(m.Form.Fields)-1))
		}
		return nil
	}
	var cmd tea.Cmd
	picker.Search, cmd = picker.Search.Update(msg)
	picker.Cursor = 0
	return cmd
}

func roleOrder(role string) int {
	switch strings.ToLower(role) {
	case "asset":
		return 0
	case "liability":
		return 1
	case "equity":
		return 2
	case "income":
		return 3
	case "expense":
		return 4
	default:
		return 5
	}
}

func roleMatchesGroup(role string, group int) bool {
	switch group {
	case groupAll:
		return true
	case groupAssets:
		return strings.EqualFold(role, "asset")
	case groupLiabilities:
		return strings.EqualFold(role, "liability")
	case groupEquity:
		return strings.EqualFold(role, "equity")
	case groupIncome:
		return strings.EqualFold(role, "income") || strings.EqualFold(role, "gain") || strings.EqualFold(role, "unrealizedGain")
	case groupExpenses:
		return strings.EqualFold(role, "expense")
	default:
		return true
	}
}

func (m *Model) accounts() []api.AccountRow {
	rows := []api.AccountRow{}
	query := strings.ToLower(strings.TrimSpace(m.AccountSearch))
	for _, account := range m.Data.Accounts.Accounts {
		if !roleMatchesGroup(account.Role, m.AccountGroup) {
			continue
		}
		if query != "" && !strings.Contains(strings.ToLower(account.Code+" "+account.Name), query) {
			continue
		}
		rows = append(rows, account)
	}
	slices.SortStableFunc(rows, func(a, b api.AccountRow) int {
		if ra, rb := roleOrder(a.Role), roleOrder(b.Role); ra != rb {
			return ra - rb
		}
		return strings.Compare(a.Code, b.Code)
	})
	return rows
}

func (m *Model) selectedAccount() *api.AccountRow {
	accounts := m.accounts()
	index := m.Cursor[areaAccounts]
	if index < 0 || index >= len(accounts) {
		return nil
	}
	account := accounts[index]
	return &account
}

func (m *Model) homeAccounts() []api.AccountRow {
	open := []api.AccountRow{}
	for _, a := range m.Data.Accounts.Accounts {
		if a.ClosedOn == nil {
			open = append(open, a)
		}
	}
	slices.SortStableFunc(open, func(a, b api.AccountRow) int {
		pa, pb := homeAccountPriority(a), homeAccountPriority(b)
		if pa != pb {
			return pa - pb
		}
		za, zb := isZeroAmount(a.Balance), isZeroAmount(b.Balance)
		if za != zb {
			if !za {
				return -1
			}
			return 1
		}
		return strings.Compare(a.Code, b.Code)
	})
	if len(open) > 8 {
		open = open[:8]
	}
	return open
}

func isCashLikeAccount(a api.AccountRow) bool {
	if !strings.EqualFold(a.Role, "asset") {
		return false
	}
	if a.Tags != nil && a.Tags.CashFlowClass != nil && strings.EqualFold(*a.Tags.CashFlowClass, "cash") {
		return true
	}
	name := strings.ToLower(a.Name)
	if strings.Contains(name, "cash") || strings.Contains(name, "bank") || strings.Contains(name, "checking") || strings.Contains(name, "savings") {
		return true
	}
	return strings.HasPrefix(a.Code, "10") || strings.HasPrefix(a.Code, "11")
}

func homeAccountPriority(a api.AccountRow) int {
	if isCashLikeAccount(a) {
		return 0
	}
	if strings.EqualFold(a.Role, "asset") {
		return 1
	}
	if strings.EqualFold(a.Role, "liability") {
		return 2
	}
	return 3
}

func (m *Model) cashTotal() string {
	if m.Data.CashFlow != nil && m.Data.CashFlow.Available && m.Data.CashFlow.ClosingCash != nil {
		return *m.Data.CashFlow.ClosingCash
	}
	vals := []string{}
	for _, a := range m.Data.Accounts.Accounts {
		if a.ClosedOn == nil && isCashLikeAccount(a) {
			vals = append(vals, a.Balance)
		}
	}
	if len(vals) > 0 {
		return sumExactDecimals(vals)
	}
	if m.Data.Reports.BalanceSheet.Assets != "" {
		return m.Data.Reports.BalanceSheet.Assets
	}
	return "0.00"
}

func (m *Model) inboxToReviewCount() int {
	if m.Data.Inbox.Counts.ToReview > 0 {
		return m.Data.Inbox.Counts.ToReview
	}
	return len(m.Data.Inbox.Items)
}

func (m *Model) selectedInboxItem() *api.InboxItem {
	if len(m.Data.Inbox.Items) == 0 {
		return nil
	}
	idx := min(max(0, m.Cursor[areaTransactions]), len(m.Data.Inbox.Items)-1)
	item := m.Data.Inbox.Items[idx]
	return &item
}

func (m *Model) selectedInboxCanAccept() bool {
	item := m.selectedInboxItem()
	return item != nil && item.Suggestion != nil
}

func (m *Model) accountLabelByID(id string) string {
	for _, a := range m.Data.Accounts.Accounts {
		if a.ID == id {
			return a.Code + " " + a.Name
		}
	}
	return id
}

func (m *Model) suggestionLabel(item api.InboxItem) string {
	if item.Suggestion == nil {
		return ""
	}
	if item.Suggestion.Legs != nil && len(*item.Suggestion.Legs) > 0 {
		legs := *item.Suggestion.Legs
		bankID := ""
		if item.LedgerAccountID != nil {
			bankID = *item.LedgerAccountID
		}
		counterparts := make([]api.InboxLeg, 0, len(legs))
		for _, leg := range legs {
			if bankID != "" && leg.AccountID == bankID {
				continue
			}
			counterparts = append(counterparts, leg)
		}
		if len(counterparts) == 0 {
			counterparts = legs
		}
		label := m.accountLabelByID(counterparts[0].AccountID)
		if len(counterparts) > 1 {
			label += fmt.Sprintf(" (+%d)", len(counterparts)-1)
		}
		return label
	}
	if item.Suggestion.Kind != "" {
		return item.Suggestion.Kind
	}
	return "Suggested"
}

func (m *Model) reportRows() []api.StatementRow {
	switch m.Statement {
	case stmtProfitAndLoss:
		return m.Data.Reports.ProfitAndLoss.Rows
	case stmtBalanceSheet:
		return m.Data.Reports.BalanceSheet.Rows
	case stmtCashFlow:
		if m.Data.CashFlow == nil || !m.Data.CashFlow.Available {
			return nil
		}
		rows := []api.StatementRow{}
		for _, sec := range m.Data.CashFlow.Sections {
			for _, line := range sec.Lines {
				code := ""
				if line.Code != nil {
					code = *line.Code
				}
				acctID := ""
				if line.AccountID != nil {
					acctID = *line.AccountID
				}
				rows = append(rows, api.StatementRow{
					AccountID: acctID,
					Code:      code,
					Name:      line.Label,
					Role:      sec.Label,
					Amount:    line.Amount,
				})
			}
		}
		return rows
	case stmtTrialBalance:
		rows := []api.StatementRow{}
		for _, row := range m.Data.Reports.TrialBalance.Rows {
			rows = append(rows, api.StatementRow{
				AccountID: row.AccountID,
				Code:      row.Code,
				Name:      row.Name,
				Role:      row.Role,
				Amount:    row.SignedBalance,
			})
		}
		return rows
	}
	return nil
}

func (m *Model) reportRowHasAccount() bool {
	rows := m.reportRows()
	if len(rows) == 0 {
		return false
	}
	idx := min(max(0, m.Cursor[areaReports]), len(rows)-1)
	return rows[idx].AccountID != ""
}

func (m *Model) rowCount() int {
	switch m.Area {
	case areaHome:
		count := len(m.homeAccounts())
		if m.inboxToReviewCount() > 0 {
			count++
		}
		return count
	case areaTransactions:
		switch m.TxView {
		case txForReview:
			return len(m.Data.Inbox.Items)
		case txPosted:
			return len(m.Data.Journal.Entries)
		default:
			return len(m.Data.Drafts.Drafts)
		}
	case areaAccounts:
		if m.Data.Activity != nil {
			return len(m.Data.Activity.Rows)
		}
		return len(m.accounts())
	case areaReports:
		return len(m.reportRows())
	}
	return 0
}

func (m *Model) clamp() {
	if m.Area == areaAccounts && m.Data.Activity != nil {
		m.ActivityCursor = min(max(0, m.ActivityCursor), max(0, len(m.Data.Activity.Rows)-1))
		return
	}
	m.Cursor[m.Area] = min(max(0, m.Cursor[m.Area]), max(0, m.rowCount()-1))
	m.HomeScroll = min(max(0, m.HomeScroll), m.homeMaxScroll())
	m.ReportScroll = min(max(0, m.ReportScroll), m.reportMaxScroll())
}

func (m *Model) clampAll() {
	for a := 0; a < areaCount; a++ {
		saved := m.Area
		m.Area = a
		m.Cursor[a] = min(max(0, m.Cursor[a]), max(0, m.rowCount()-1))
		m.Area = saved
	}
	if m.Data.Activity != nil {
		m.ActivityCursor = min(max(0, m.ActivityCursor), max(0, len(m.Data.Activity.Rows)-1))
	}
	m.PeriodCursor = min(max(0, m.PeriodCursor), max(0, len(m.Data.Periods.Periods)-1))
	m.HomeScroll = min(max(0, m.HomeScroll), m.homeMaxScroll())
	m.ReportScroll = min(max(0, m.ReportScroll), m.reportMaxScroll())
}

func (m *Model) openSelected() tea.Cmd {
	m.clamp()
	if m.rowCount() == 0 {
		return nil
	}
	switch m.Area {
	case areaHome:
		if m.homeReviewBannerSelected() {
			m.Area = areaTransactions
			m.TxView = txForReview
			m.TxViewChosen = true
			m.Cursor[areaTransactions] = 0
			m.HomeScroll = 0
			return nil
		}
		accounts := m.homeAccounts()
		idx := m.Cursor[areaHome]
		if m.inboxToReviewCount() > 0 {
			idx--
		}
		if idx < 0 || idx >= len(accounts) {
			return nil
		}
		return m.activity(accounts[idx].ID, 1)
	case areaTransactions:
		index := m.Cursor[areaTransactions]
		switch m.TxView {
		case txForReview:
			item := m.Data.Inbox.Items[index]
			m.detail("Transaction for review", m.inboxItemContent(item))
			itemCopy := item
			m.DetailInboxItem = &itemCopy
			return nil
		case txPosted:
			return m.journal(m.Data.Journal.Entries[index].ID, false)
		default: // txDrafts
			draft := m.Data.Drafts.Drafts[index]
			m.DraftReadStatus = draft.Status
			m.DraftPostingOperationID = ""
			if draft.PostingOperationID != nil {
				m.LastOperationID = *draft.PostingOperationID
				m.DraftPostingOperationID = *draft.PostingOperationID
			}
			if draft.Status != "draft" {
				m.syncTheme()
				m.Form = journalFormStyled(draft.Data, draft.ID, draft.Version, m.Theme.TextInputStyles())
				instruction := "This posting is unresolved. Press o to inspect its status or u to resume the retained request. Press r to reopen only if a confirmed refusal is reported."
				if draft.Status == "rejected" {
					instruction = "Press r to recover this draft for editing. The rejected operation remains inspectable with o."
				}
				m.detail("Retained draft ("+draft.Status+")", m.draftContent(draft, instruction))
				m.LastDetailRaw = jsonText(mustJSON(draft))
				return nil
			}
			if !m.can("draft") {
				m.detail("Draft (read-only)", m.draftContent(draft, ""))
				m.LastDetailRaw = jsonText(mustJSON(draft))
				return nil
			}
			m.syncTheme()
			return m.openForm(journalFormStyled(draft.Data, draft.ID, draft.Version, m.Theme.TextInputStyles()), 0)
		}
	case areaAccounts:
		if m.Data.Activity != nil {
			row := m.Data.Activity.Rows[m.ActivityCursor]
			return m.journal(row.JournalID, true)
		}
		account := m.selectedAccount()
		if account != nil {
			return m.activity(account.ID, 1)
		}
	case areaReports:
		rows := m.reportRows()
		row := rows[m.Cursor[areaReports]]
		if row.AccountID != "" {
			return m.activity(row.AccountID, 1)
		}
	}
	return nil
}

func (m *Model) page(delta int) tea.Cmd {
	if m.Area == areaAccounts && m.Data.Activity != nil {
		scope := m.Data.Activity
		if delta > 0 && scope.Page*scope.PageSize >= scope.Count {
			return nil
		}
		if delta < 0 && scope.Page <= 1 {
			return nil
		}
		return m.activity(scope.Account.ID, max(1, scope.Page+delta))
	}
	if m.Area != areaTransactions {
		return nil
	}
	switch m.TxView {
	case txForReview:
		if delta > 0 && m.TxPages[txForReview]*m.Data.Inbox.PageSize >= m.Data.Inbox.Count {
			return nil
		}
		if delta < 0 && m.TxPages[txForReview] <= 1 {
			return nil
		}
		m.TxPages[txForReview] = max(1, m.TxPages[txForReview]+delta)
		m.Cursor[areaTransactions] = 0
		return m.refreshInbox()
	case txPosted:
		if delta > 0 && m.TxPages[txPosted]*m.Data.Journal.PageSize >= m.Data.Journal.Count {
			return nil
		}
		if delta < 0 && m.TxPages[txPosted] <= 1 {
			return nil
		}
		if m.Data.Journal.Scope.Revision != "" {
			revision := m.Data.Journal.Scope.Revision
			m.Revision = &revision
		}
		m.TxPages[txPosted] = max(1, m.TxPages[txPosted]+delta)
		m.Cursor[areaTransactions] = 0
		return m.refreshJournal()
	default: // txDrafts
		if delta > 0 && m.TxPages[txDrafts]*m.Data.Drafts.PageSize >= m.Data.Drafts.Count {
			return nil
		}
		if delta < 0 && m.TxPages[txDrafts] <= 1 {
			return nil
		}
		m.TxPages[txDrafts] = max(1, m.TxPages[txDrafts]+delta)
		m.Cursor[areaTransactions] = 0
		return m.refreshDrafts()
	}
}

func (m *Model) discard() tea.Cmd {
	if m.TxView != txDrafts || len(m.Data.Drafts.Drafts) == 0 || !m.can("draft") {
		return nil
	}
	idx := min(max(0, m.Cursor[areaTransactions]), len(m.Data.Drafts.Drafts)-1)
	draft := m.Data.Drafts.Drafts[idx]
	client, id := m.Client, api.NewOperationID()
	return m.taskWithLabel("discarded", id, "Discarding draft", func(ctx context.Context) (any, error) {
		return client.DraftsDiscard(ctx, api.DraftVersionInput{DraftID: draft.ID, ExpectedVersion: draft.Version}, id)
	})
}

func mustJSON(value any) json.RawMessage { raw, _ := json.Marshal(value); return raw }

func jsonText(raw json.RawMessage) string {
	var value any
	if json.Unmarshal(raw, &value) != nil {
		return string(raw)
	}
	formatted, _ := json.MarshalIndent(value, "", "  ")
	return string(formatted)
}
