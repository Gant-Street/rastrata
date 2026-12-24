package cli

import (
	"fmt"
	"io"
	"os"
	"strconv"
	"strings"

	"charm.land/lipgloss/v2"
	"charm.land/lipgloss/v2/table"
	"github.com/charmbracelet/x/ansi"
	"github.com/charmbracelet/x/term"
)

// Swiss Ledger palette and Lipgloss v2 styling for human-facing CLI output.
//
// Master colours (docs/reference/design-language.md):
//   - Ink:            #000000 (light) / #ffffff (dark)
//   - Muted:          #5c5c5c (light) / #adadad (dark)
//   - Divider:        #e3e3e3 (light) / #363636 (dark)
//   - Penguin Orange: #ff6600 (light) / #ff6600 (dark) - strictly for "needs you"
//   - NASA Blue:      #0b3d91 (light) / #91a8ce (dark) - URLs and focus
//   - Railway Red:    #c50000 (light) / #f36666 (dark) - errors and failures
//
// ZERO ANSI sequences are emitted when stdout is piped (unless FORCE_COLOR/CLICOLOR_FORCE),
// --json is active, --no-color is set, NO_COLOR is set, or TERM=dumb.
// Never uses middle-dot separators and never puts stdin into raw mode.
type ledgerTheme struct {
	styled bool
	isDark bool
	width  int

	ink     lipgloss.Style
	muted   lipgloss.Style
	divider lipgloss.Style
	orange  lipgloss.Style
	blue    lipgloss.Style
	red     lipgloss.Style

	title      lipgloss.Style
	section    lipgloss.Style
	command    lipgloss.Style
	label      lipgloss.Style
	value      lipgloss.Style
	figure     lipgloss.Style
	grandTotal lipgloss.Style
	border     lipgloss.Style
}

func forceColorEnabled() bool {
	if v := strings.TrimSpace(os.Getenv("CLICOLOR_FORCE")); v != "" && v != "0" {
		return true
	}
	if v := strings.TrimSpace(os.Getenv("FORCE_COLOR")); v != "" && v != "0" {
		return true
	}
	return false
}

func shouldStyle(w io.Writer, o Options) bool {
	if o.NoColor {
		return false
	}
	if o.Format == "json" && o.FormatGiven {
		return false
	}
	if o.Format == "csv" {
		return false
	}
	if os.Getenv("NO_COLOR") != "" {
		return false
	}
	if strings.EqualFold(strings.TrimSpace(os.Getenv("TERM")), "dumb") {
		return false
	}
	if forceColorEnabled() {
		return true
	}
	return isTerminal(w)
}

func terminalWidth(w io.Writer) int {
	if fd, ok := writerFD(w); ok && term.IsTerminal(fd) {
		if width, _, err := term.GetSize(fd); err == nil && width >= 40 {
			if width > 108 {
				return 108
			}
			return width
		}
	}
	return 84
}

// detectDarkBackground chooses light or dark theme instantaneously (<1ms) from environment
// signals without ever querying the terminal in raw mode (which blocks 2-4s and consumes stdin).
func detectDarkBackground() bool {
	switch strings.ToLower(strings.TrimSpace(os.Getenv("RASTRATA_THEME"))) {
	case "light":
		return false
	case "dark":
		return true
	}
	if raw := strings.TrimSpace(os.Getenv("COLORFGBG")); raw != "" {
		parts := strings.Split(raw, ";")
		if bg, err := strconv.Atoi(strings.TrimSpace(parts[len(parts)-1])); err == nil {
			// Standard ANSI color indices: 0-6 and 8 are dark; 7 and 9-15 are light.
			return bg <= 6 || bg == 8
		}
	}
	return true
}

func newLedgerTheme(out io.Writer, o Options) ledgerTheme {
	styled := shouldStyle(out, o)
	width := terminalWidth(out)
	isDark := true
	if styled {
		isDark = detectDarkBackground()
	}
	return buildLedgerTheme(styled, isDark, width)
}

func buildLedgerTheme(styled, isDark bool, width int) ledgerTheme {
	if width < 40 {
		width = 84
	}
	if !styled {
		plain := lipgloss.NewStyle()
		return ledgerTheme{
			styled:     false,
			isDark:     isDark,
			width:      width,
			ink:        plain,
			muted:      plain,
			divider:    plain,
			orange:     plain,
			blue:       plain,
			red:        plain,
			title:      plain,
			section:    plain,
			command:    plain,
			label:      plain,
			value:      plain,
			figure:     plain,
			grandTotal: plain,
			border:     plain,
		}
	}

	lightDark := lipgloss.LightDark(isDark)
	inkColor := lightDark(lipgloss.Color("#000000"), lipgloss.Color("#ffffff"))
	mutedColor := lightDark(lipgloss.Color("#5c5c5c"), lipgloss.Color("#adadad"))
	dividerColor := lightDark(lipgloss.Color("#e3e3e3"), lipgloss.Color("#363636"))
	orangeColor := lightDark(lipgloss.Color("#ff6600"), lipgloss.Color("#ff6600"))
	blueColor := lightDark(lipgloss.Color("#0b3d91"), lipgloss.Color("#91a8ce"))
	redColor := lightDark(lipgloss.Color("#c50000"), lipgloss.Color("#f36666"))

	ink := lipgloss.NewStyle().Foreground(inkColor)
	muted := lipgloss.NewStyle().Foreground(mutedColor)
	divider := lipgloss.NewStyle().Foreground(dividerColor)
	orange := lipgloss.NewStyle().Foreground(orangeColor)
	blue := lipgloss.NewStyle().Foreground(blueColor)
	red := lipgloss.NewStyle().Foreground(redColor)

	return ledgerTheme{
		styled:     true,
		isDark:     isDark,
		width:      width,
		ink:        ink,
		muted:      muted,
		divider:    divider,
		orange:     orange,
		blue:       blue,
		red:        red,
		title:      ink.Bold(true),
		section:    muted.Bold(true),
		command:    ink.Bold(true),
		label:      muted,
		value:      ink,
		figure:     ink,
		grandTotal: ink.Bold(true),
		border:     divider,
	}
}

func (t ledgerTheme) ruleWidth() int {
	w := t.width
	if w > 76 {
		w = 76
	}
	if w < 40 {
		w = 40
	}
	return w
}

func (t ledgerTheme) topRule() string {
	return t.ink.Render(strings.Repeat("━", t.ruleWidth()))
}

func (t ledgerTheme) attentionRule() string {
	return t.orange.Render(strings.Repeat("━", t.ruleWidth()))
}

func (t ledgerTheme) errorRule() string {
	return t.red.Render(strings.Repeat("━", t.ruleWidth()))
}

func (t ledgerTheme) thinRule() string {
	return t.divider.Render(strings.Repeat("─", t.ruleWidth()))
}

func (t ledgerTheme) doubleRuleOf(width int) string {
	if width < 20 {
		width = t.ruleWidth()
	}
	return t.ink.Render(strings.Repeat("═", width))
}

func (t ledgerTheme) doubleRule() string {
	return t.doubleRuleOf(t.ruleWidth())
}

// attentionCell renders Penguin Orange strictly for "needs you" items.
func (t ledgerTheme) attentionCell(text string) string {
	if text == "" {
		return ""
	}
	return t.orange.Bold(t.styled).Render("■ " + text)
}

// errorCell renders Railway Red for failures and errors.
func (t ledgerTheme) errorCell(text string) string {
	if text == "" {
		return ""
	}
	return t.red.Bold(t.styled).Render("■ " + text)
}

func (t ledgerTheme) link(raw string) string {
	if !t.styled {
		return raw
	}
	return t.blue.Underline(true).Render(raw)
}

func (t ledgerTheme) finalize(text string) string {
	if !t.styled {
		return ansi.Strip(text)
	}
	return text
}

var ledgerTableBorder = lipgloss.Border{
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
	Middle:       "━",
	MiddleTop:    "━",
	MiddleBottom: "─",
}

var ledgerStatementTableBorder = lipgloss.Border{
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
	Middle:       "━",
	MiddleTop:    "━",
	MiddleBottom: "═",
}

// renderTable renders a Swiss-ledger table: single heavy header underline (━), light bottom rule (─),
// no double top rules, no vertical box walls, constrained cleanly to t.width.
func (t ledgerTheme) renderTable(headers []string, rows [][]string, rightCols map[int]bool, attentionRows map[int]bool) string {
	return t.renderLedgerTable(headers, rows, rightCols, attentionRows, nil, false)
}

// renderStatementTable renders a financial statement table with a single ━ header underline,
// bold total rows, and a single ═ bottom rule matching the exact table width.
func (t ledgerTheme) renderStatementTable(headers []string, rows [][]string, rightCols map[int]bool, boldRows map[int]bool) string {
	return t.renderLedgerTable(headers, rows, rightCols, nil, boldRows, true)
}

func (t ledgerTheme) renderLedgerTable(headers []string, rows [][]string, rightCols map[int]bool, attentionRows map[int]bool, boldRows map[int]bool, statement bool) string {
	lastCol := len(headers) - 1
	border := ledgerTableBorder
	borderStyle := t.border
	if statement {
		border = ledgerStatementTableBorder
		borderStyle = t.ink
	}
	tbl := table.New().
		Width(t.width).
		Border(border).
		BorderTop(false).
		BorderHeader(true).
		BorderBottom(true).
		BorderLeft(false).
		BorderRight(false).
		BorderColumn(false).
		BorderRow(false).
		BorderStyle(borderStyle).
		Headers(headers...).
		Rows(rows...).
		StyleFunc(func(row, col int) lipgloss.Style {
			s := t.value
			if row == table.HeaderRow {
				s = t.section
			} else if attentionRows[row] && col == lastCol {
				s = t.orange.Bold(t.styled)
			} else if boldRows[row] {
				s = t.grandTotal
			}
			if rightCols[col] {
				s = s.Align(lipgloss.Right)
			}
			if col < lastCol {
				s = s.PaddingRight(2)
			}
			return s
		})
	return t.finalize(tbl.Render())
}

// wrapText wraps plain text to maxWidth columns on word boundaries.
func wrapText(text string, maxWidth int) []string {
	text = strings.TrimSpace(text)
	if text == "" {
		return nil
	}
	if maxWidth < 16 {
		maxWidth = 16
	}
	if ansi.StringWidth(text) <= maxWidth {
		return []string{text}
	}
	words := strings.Fields(text)
	if len(words) == 0 {
		return nil
	}
	var lines []string
	cur := words[0]
	curW := ansi.StringWidth(cur)
	for _, w := range words[1:] {
		ww := ansi.StringWidth(w)
		if curW+1+ww <= maxWidth {
			cur += " " + w
			curW += 1 + ww
		} else {
			lines = append(lines, cur)
			cur = w
			curW = ww
		}
	}
	lines = append(lines, cur)
	return lines
}

// renderKV renders a Swiss-ledger block with a top rule and ansi-width aligned key-value pairs,
// wrapping long plain values neatly to t.width with a hanging indent.
func (t ledgerTheme) renderKV(heading string, subtitle string, rule string, pairs [][2]string) string {
	var b strings.Builder
	b.WriteString(rule + "\n")
	if heading != "" {
		b.WriteString(t.title.Render(heading))
		if subtitle != "" {
			b.WriteString("  " + t.muted.Render(subtitle))
		}
		b.WriteString("\n")
	}
	labelWidth := 0
	for _, p := range pairs {
		if w := ansi.StringWidth(p[0]); w > labelWidth {
			labelWidth = w
		}
	}
	if labelWidth < 12 {
		labelWidth = 12
	}
	valWidth := t.width - labelWidth - 2
	if valWidth < 24 {
		valWidth = 24
	}
	indent := strings.Repeat(" ", labelWidth+2)
	for _, p := range pairs {
		if p[1] == "" {
			continue
		}
		padCount := labelWidth - ansi.StringWidth(p[0]) + 2
		if padCount < 2 {
			padCount = 2
		}
		pad := strings.Repeat(" ", padCount)
		// Wrap plain (non-ANSI) values that exceed available width; preserve already-styled values as-is.
		if !strings.Contains(p[1], "\x1b") && ansi.StringWidth(p[1]) > valWidth {
			wrapped := wrapText(p[1], valWidth)
			for i, line := range wrapped {
				if i == 0 {
					fmt.Fprintf(&b, "%s%s%s\n", t.label.Render(p[0]), pad, t.value.Render(line))
				} else {
					fmt.Fprintf(&b, "%s%s\n", indent, t.value.Render(line))
				}
			}
			continue
		}
		fmt.Fprintf(&b, "%s%s%s\n", t.label.Render(p[0]), pad, p[1])
	}
	return t.finalize(strings.TrimRight(b.String(), "\n"))
}

// writeStyled prints rendered text to w, downsampling through Lipgloss when styled and
// writing plain ANSI-free text otherwise.
func writeStyled(w io.Writer, t ledgerTheme, rendered string) {
	clean := strings.TrimRight(t.finalize(rendered), "\n")
	if !t.styled {
		fmt.Fprintln(w, clean)
		return
	}
	if forceColorEnabled() && !isTerminal(w) {
		fmt.Fprintln(w, clean)
		return
	}
	_, _ = lipgloss.Fprintln(w, clean)
}
