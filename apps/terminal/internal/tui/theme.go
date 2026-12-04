package tui

import (
	"image/color"
	"math/big"
	"os"
	"strconv"
	"strings"

	"charm.land/bubbles/v2/help"
	"charm.land/bubbles/v2/textinput"
	tea "charm.land/bubbletea/v2"
	"charm.land/lipgloss/v2"
)

// detectNoColor reports whether terminal output must disable ANSI color sequences.
func detectNoColor() bool {
	if os.Getenv("NO_COLOR") != "" {
		return true
	}
	return strings.EqualFold(strings.TrimSpace(os.Getenv("TERM")), "dumb")
}

// detectInitialDark guesses initial terminal polarity before Bubble Tea's OSC 11
// background color reply arrives, avoiding a dark-to-light startup flash on light terminals.
func detectInitialDark() bool {
	switch strings.ToLower(strings.TrimSpace(os.Getenv("RASTRATA_THEME"))) {
	case "light":
		return false
	case "dark":
		return true
	}
	if cfg := strings.TrimSpace(os.Getenv("COLORFGBG")); cfg != "" {
		parts := strings.Split(cfg, ";")
		for i := len(parts) - 1; i >= 0; i-- {
			p := strings.TrimSpace(parts[i])
			if p == "" {
				continue
			}
			if bg, err := strconv.Atoi(p); err == nil {
				if bg == 7 || bg == 15 || bg == 231 || (bg >= 250 && bg <= 255) {
					return false
				}
				return true
			}
			break
		}
	}
	return true
}

// Theme defines Rastrata's Swiss Ledger palette and Lipgloss v2 styles.
// It adapts cleanly to light and dark terminals via lipgloss.LightDark and
// produces unstyled output with zero ANSI sequences when NoColor is enabled.
type Theme struct {
	IsDark  bool
	NoColor bool

	// Five master tokens resolved for the active terminal polarity.
	Ink        color.Color
	Muted      color.Color
	Divider    color.Color
	SelectedBg color.Color
	Orange     color.Color
	OrangeFg   color.Color
	Blue       color.Color
	Red        color.Color

	// Composed semantic styles.
	Wordmark        lipgloss.Style
	Title           lipgloss.Style
	SectionLabel    lipgloss.Style
	InkStyle        lipgloss.Style
	MutedStyle      lipgloss.Style
	DividerStyle    lipgloss.Style
	HeavyRuleStyle  lipgloss.Style
	DoubleRuleStyle lipgloss.Style
	SelectedRow     lipgloss.Style
	TabActive       lipgloss.Style
	TabInactive     lipgloss.Style
	SubTabActive    lipgloss.Style
	SubTabInactive  lipgloss.Style
	AttentionCell   lipgloss.Style
	AttentionText   lipgloss.Style
	FocusStyle      lipgloss.Style
	LinkStyle       lipgloss.Style
	ErrorStyle      lipgloss.Style
	TotalStyle      lipgloss.Style
	ZeroAmount      lipgloss.Style
	AmountStyle     lipgloss.Style
	SpinnerStyle    lipgloss.Style
	TableHeader     lipgloss.Style
}

// NewTheme builds Rastrata's 5-color Swiss Ledger theme for the given polarity.
func NewTheme(isDark, noColor bool) Theme {
	t := Theme{IsDark: isDark, NoColor: noColor}
	if noColor {
		plain := lipgloss.NewStyle()
		t.Wordmark = plain
		t.Title = plain
		t.SectionLabel = plain
		t.InkStyle = plain
		t.MutedStyle = plain
		t.DividerStyle = plain
		t.HeavyRuleStyle = plain
		t.DoubleRuleStyle = plain
		t.SelectedRow = plain
		t.TabActive = plain
		t.TabInactive = plain
		t.SubTabActive = plain
		t.SubTabInactive = plain
		t.AttentionCell = plain
		t.AttentionText = plain
		t.FocusStyle = plain
		t.LinkStyle = plain
		t.ErrorStyle = plain
		t.TotalStyle = plain
		t.ZeroAmount = plain
		t.AmountStyle = plain
		t.SpinnerStyle = plain
		t.TableHeader = plain
		return t
	}

	ld := lipgloss.LightDark(isDark)
	t.Ink = ld(lipgloss.Color("#000000"), lipgloss.Color("#ffffff"))
	t.Muted = ld(lipgloss.Color("#5c5c5c"), lipgloss.Color("#adadad"))
	t.Divider = ld(lipgloss.Color("#e3e3e3"), lipgloss.Color("#363636"))
	t.SelectedBg = ld(lipgloss.Color("#ebebeb"), lipgloss.Color("#2b2b2b"))
	t.Orange = lipgloss.Color("#ff6600")
	t.OrangeFg = lipgloss.Color("#000000")
	t.Blue = ld(lipgloss.Color("#0b3d91"), lipgloss.Color("#91a8ce"))
	t.Red = ld(lipgloss.Color("#c50000"), lipgloss.Color("#f36666"))

	t.Wordmark = lipgloss.NewStyle().Foreground(t.Ink).Bold(true)
	t.Title = lipgloss.NewStyle().Foreground(t.Ink).Bold(true)
	t.SectionLabel = lipgloss.NewStyle().Foreground(t.Muted).Bold(true)
	t.InkStyle = lipgloss.NewStyle().Foreground(t.Ink)
	t.MutedStyle = lipgloss.NewStyle().Foreground(t.Muted)
	t.DividerStyle = lipgloss.NewStyle().Foreground(t.Divider)
	t.HeavyRuleStyle = lipgloss.NewStyle().Foreground(t.Ink)
	t.DoubleRuleStyle = lipgloss.NewStyle().Foreground(t.Ink)
	t.SelectedRow = lipgloss.NewStyle().Background(t.SelectedBg).Foreground(t.Ink).Bold(true)
	t.TabActive = lipgloss.NewStyle().Foreground(t.Ink).Bold(true).Underline(true)
	t.TabInactive = lipgloss.NewStyle().Foreground(t.Muted)
	t.SubTabActive = lipgloss.NewStyle().Foreground(t.Ink).Bold(true).Underline(true)
	t.SubTabInactive = lipgloss.NewStyle().Foreground(t.Muted)
	t.AttentionCell = lipgloss.NewStyle().Background(t.Orange).Foreground(t.OrangeFg).Bold(true).Padding(0, 1)
	t.AttentionText = lipgloss.NewStyle().Foreground(t.Orange).Bold(true)
	t.FocusStyle = lipgloss.NewStyle().Foreground(t.Blue).Bold(true)
	t.LinkStyle = lipgloss.NewStyle().Foreground(t.Blue)
	t.ErrorStyle = lipgloss.NewStyle().Foreground(t.Red).Bold(true)
	t.TotalStyle = lipgloss.NewStyle().Foreground(t.Ink).Bold(true)
	t.ZeroAmount = lipgloss.NewStyle().Foreground(t.Muted)
	t.AmountStyle = lipgloss.NewStyle().Foreground(t.Ink)
	t.SpinnerStyle = lipgloss.NewStyle().Foreground(t.Muted)
	t.TableHeader = lipgloss.NewStyle().Foreground(t.Muted)
	return t
}

// HeavyRule renders Rastrata's heavy top ink rule (━).
func (t Theme) HeavyRule(width int) string {
	return t.HeavyRuleStyle.Render(strings.Repeat("━", max(1, width)))
}

// Hairline renders a subtle horizontal divider rule (─).
func (t Theme) Hairline(width int) string {
	return t.DividerStyle.Render(strings.Repeat("─", max(1, width)))
}

// DoubleRule renders the accountant's grand-total double rule (═).
func (t Theme) DoubleRule(width int) string {
	return t.DoubleRuleStyle.Render(strings.Repeat("═", max(1, width)))
}

// TextInputStyles builds Bubbles v2 textinput styles using Rastrata tokens.
func (t Theme) TextInputStyles() textinput.Styles {
	if t.NoColor {
		plain := lipgloss.NewStyle()
		return textinput.Styles{
			Focused: textinput.StyleState{Text: plain, Placeholder: plain, Suggestion: plain, Prompt: plain},
			Blurred: textinput.StyleState{Text: plain, Placeholder: plain, Suggestion: plain, Prompt: plain},
			Cursor:  textinput.CursorStyle{Shape: tea.CursorBar, Blink: false},
		}
	}
	styles := textinput.DefaultStyles(t.IsDark)
	styles.Focused.Prompt = lipgloss.NewStyle().Foreground(t.Blue).Bold(true)
	styles.Focused.Text = lipgloss.NewStyle().Foreground(t.Ink)
	styles.Focused.Placeholder = lipgloss.NewStyle().Foreground(t.Muted)
	styles.Blurred.Prompt = lipgloss.NewStyle().Foreground(t.Muted)
	styles.Blurred.Text = lipgloss.NewStyle().Foreground(t.Ink)
	styles.Blurred.Placeholder = lipgloss.NewStyle().Foreground(t.Muted)
	styles.Cursor = textinput.CursorStyle{Color: t.Blue, Shape: tea.CursorBar, Blink: false}
	return styles
}

// HelpStyles builds Bubbles v2 help styles using Rastrata tokens.
func (t Theme) HelpStyles() help.Styles {
	if t.NoColor {
		plain := lipgloss.NewStyle()
		return help.Styles{
			Ellipsis:       plain,
			ShortKey:       plain,
			ShortDesc:      plain,
			ShortSeparator: plain,
			FullKey:        plain,
			FullDesc:       plain,
			FullSeparator:  plain,
		}
	}
	styles := help.DefaultStyles(t.IsDark)
	styles.ShortKey = lipgloss.NewStyle().Foreground(t.Ink).Bold(true)
	styles.ShortDesc = lipgloss.NewStyle().Foreground(t.Muted)
	styles.ShortSeparator = lipgloss.NewStyle().Foreground(t.Divider)
	styles.FullKey = lipgloss.NewStyle().Foreground(t.Ink).Bold(true)
	styles.FullDesc = lipgloss.NewStyle().Foreground(t.Muted)
	styles.FullSeparator = lipgloss.NewStyle().Foreground(t.Divider)
	styles.Ellipsis = lipgloss.NewStyle().Foreground(t.Muted)
	return styles
}

// LedgerBorder returns a horizontal-only Swiss Ledger border for data tables.
func (t Theme) LedgerBorder() lipgloss.Border {
	return lipgloss.Border{
		Top:          "━",
		Bottom:       "─",
		Left:         "",
		Right:        "",
		TopLeft:      "",
		TopRight:     "",
		BottomLeft:   "",
		BottomRight:  "",
		MiddleLeft:   "",
		MiddleRight:  "",
		Middle:       "─",
		MiddleTop:    "━",
		MiddleBottom: "─",
	}
}

// StatementBorder returns a Swiss Ledger financial statement border with a
// heavy top rule and double bottom grand-total rule.
func (t Theme) StatementBorder() lipgloss.Border {
	return lipgloss.Border{
		Top:          "━",
		Bottom:       "═",
		Left:         "",
		Right:        "",
		TopLeft:      "",
		TopRight:     "",
		BottomLeft:   "",
		BottomRight:  "",
		MiddleLeft:   "",
		MiddleRight:  "",
		Middle:       "─",
		MiddleTop:    "━",
		MiddleBottom: "═",
	}
}

// isZeroAmount reports whether a decimal monetary string equals zero.
func isZeroAmount(raw string) bool {
	s := strings.TrimSpace(raw)
	if s == "" {
		return true
	}
	s = strings.TrimLeft(s, "+-$€£ ")
	hasDigit := false
	for _, r := range s {
		switch {
		case r == '0' || r == '.' || r == ',':
			if r == '0' {
				hasDigit = true
			}
		case r >= '1' && r <= '9':
			return false
		default:
			if r >= 'A' && r <= 'Z' || r == ' ' {
				continue
			}
			return false
		}
	}
	return hasDigit || s == ""
}

func currencySymbol(code string) string {
	switch strings.ToUpper(strings.TrimSpace(code)) {
	case "USD", "":
		return "$"
	case "EUR":
		return "€"
	case "GBP":
		return "£"
	default:
		return ""
	}
}

// formatDecimalCommas adds thousands separators to an exact decimal string
// using pure string manipulation (never float64) so arbitrary precision is preserved.
func formatDecimalCommas(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return "0.00"
	}
	neg := false
	if strings.HasPrefix(s, "-") {
		neg = true
		s = s[1:]
	} else if strings.HasPrefix(s, "+") {
		s = s[1:]
	}
	whole, frac, hasDot := strings.Cut(s, ".")
	if whole == "" {
		whole = "0"
	}
	// Only group if whole consists solely of ASCII digits.
	for i := 0; i < len(whole); i++ {
		if whole[i] < '0' || whole[i] > '9' {
			return raw
		}
	}
	var b strings.Builder
	if neg && !isZeroAmount(raw) {
		b.WriteByte('-')
	}
	n := len(whole)
	rem := n % 3
	if rem > 0 {
		b.WriteString(whole[:rem])
		if n > rem {
			b.WriteByte(',')
		}
	}
	for i := rem; i < n; i += 3 {
		if i > rem {
			b.WriteByte(',')
		}
		b.WriteString(whole[i : i+3])
	}
	if hasDot {
		b.WriteByte('.')
		b.WriteString(frac)
	}
	return b.String()
}

// formatMoney formats a monetary amount with currency symbol and exact comma
// grouping (for example, "$1,200.00" or "-$50.00").
func formatMoney(raw, currency string) string {
	formatted := formatDecimalCommas(raw)
	neg := strings.HasPrefix(formatted, "-")
	unsigned := strings.TrimPrefix(formatted, "-")
	sym := currencySymbol(currency)
	if sym != "" {
		if neg {
			return "-" + sym + unsigned
		}
		return sym + unsigned
	}
	code := strings.ToUpper(strings.TrimSpace(currency))
	if code == "" {
		return formatted
	}
	if neg {
		return "-" + unsigned + " " + code
	}
	return unsigned + " " + code
}

// formatFigure formats a column figure under a unit-labeled header (e.g. "Balance, USD").
// Zero amounts render with the currency symbol ("$0.00") when currency uses a symbol,
// or as exact comma-grouped figures.
func formatFigure(raw, currency string) string {
	return formatMoney(raw, currency)
}

// sumExactDecimals sums exact 2-decimal accounting strings via big.Int so
// balances of any magnitude never overflow or lose precision.
func sumExactDecimals(values []string) string {
	total := new(big.Int)
	for _, raw := range values {
		cents, ok := parseExactCents(raw)
		if !ok {
			continue
		}
		total.Add(total, cents)
	}
	return formatExactCents(total)
}

func parseExactCents(raw string) (*big.Int, bool) {
	s := strings.TrimSpace(raw)
	if s == "" {
		return big.NewInt(0), true
	}
	neg := false
	if strings.HasPrefix(s, "-") {
		neg = true
		s = s[1:]
	} else if strings.HasPrefix(s, "+") {
		s = s[1:]
	}
	s = strings.ReplaceAll(s, ",", "")
	whole, frac, _ := strings.Cut(s, ".")
	if whole == "" {
		whole = "0"
	}
	switch len(frac) {
	case 0:
		frac = "00"
	case 1:
		frac += "0"
	default:
		frac = frac[:2]
	}
	val, ok := new(big.Int).SetString(whole+frac, 10)
	if !ok {
		return nil, false
	}
	if neg {
		val.Neg(val)
	}
	return val, true
}

func formatExactCents(cents *big.Int) string {
	if cents == nil || cents.Sign() == 0 {
		return "0.00"
	}
	neg := cents.Sign() < 0
	abs := new(big.Int).Abs(cents)
	digits := abs.String()
	for len(digits) < 3 {
		digits = "0" + digits
	}
	whole := digits[:len(digits)-2]
	frac := digits[len(digits)-2:]
	if neg {
		return "-" + whole + "." + frac
	}
	return whole + "." + frac
}
