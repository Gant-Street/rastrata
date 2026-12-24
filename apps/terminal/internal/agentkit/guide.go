package agentkit

import (
	"fmt"
	"strings"
)

// GuideTopic describes one top-level (##) section of the embedded bookkeeping guide so an agent
// can read only the section it needs instead of loading the entire 112 KB guide into context.
type GuideTopic struct {
	Slug  string `json:"slug"`
	Title string `json:"title"`
	Bytes int    `json:"bytes"`
}

// guideSection holds one parsed section along with its text.
type guideSection struct {
	topic GuideTopic
	text  string
}

// shortSlugs maps well-known guide headings to concise, memorable topic slugs. Any new heading
// not in this table gets a deterministic hyphenated slug from its title so new sections work
// automatically without editing this file.
var shortSlugs = map[string]string{
	"Running the books with Rastrata":                                "runbook",
	"What changed in the books":                                      "changes",
	"Record an economic event":                                       "journals",
	"Recover safely":                                                 "recovery",
	"Correct, configure and close":                                   "correct",
	"Bringing in earlier years":                                      "history",
	"Explain figures":                                                "explain",
	"Basis and fiscal calendar":                                      "calendar",
	"Charts, templates and tags":                                     "chart",
	"Reconcile an account to its statement":                          "reconcile",
	"When an accountant asks for support for a bank balance":         "reconcile-report",
	"Stripe: every charge, fee, refund, dispute and payout":          "stripe",
	"Bank feed: SimpleFIN Bridge":                                    "bankfeed",
	"Import a bank statement file":                                   "import",
	"Rules and the local classifier":                                 "rules",
	"Work the Inbox (bank, card and Stripe lines)":                   "inbox",
	"Take a posted line back, and the business name":                 "undo",
	"Clean up a catch-all account, and fix a category in bulk":       "catchall",
	"Back up, verify and export the books":                           "backups",
	"Read the financial statements":                                  "reports",
	"A line as a share of income":                                    "share",
	"Check period-over-period variances before closing":              "variance",
	"Move a business from another system":                            "cutover",
	"Move a business in with the files its owner has":                "intake",
	"Get the books ready for tax time":                               "tax",
	"See who the books paid and who paid them":                       "payees",
	"Monthly schedules: prepaids, depreciation and deferred revenue": "schedules",
	"Multi-company consolidation":                                    "consolidation",
	"Tools and operations":                                           "tools",
}

func slugForTitle(title string, used map[string]bool) string {
	base := shortSlugs[title]
	if base == "" {
		var out strings.Builder
		dash := false
		for _, r := range strings.ToLower(title) {
			if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') {
				out.WriteRune(r)
				dash = false
			} else if !dash && out.Len() > 0 {
				out.WriteByte('-')
				dash = true
			}
		}
		base = strings.Trim(out.String(), "-")
		if base == "" {
			base = "section"
		}
	}
	candidate := base
	for n := 2; used[candidate]; n++ {
		candidate = fmt.Sprintf("%s-%d", base, n)
	}
	used[candidate] = true
	return candidate
}

func parseGuideSections(text string) []guideSection {
	lines := strings.SplitAfter(text, "\n")
	used := map[string]bool{}
	var sections []guideSection
	var currentTitle string
	var current strings.Builder
	flush := func() {
		if currentTitle == "" {
			return
		}
		body := strings.TrimSpace(current.String()) + "\n"
		slug := slugForTitle(currentTitle, used)
		sections = append(sections, guideSection{
			topic: GuideTopic{Slug: slug, Title: currentTitle, Bytes: len(body)},
			text:  body,
		})
	}
	for _, line := range lines {
		if strings.HasPrefix(line, "## ") {
			flush()
			currentTitle = strings.TrimSpace(strings.TrimPrefix(line, "## "))
			current.Reset()
			current.WriteString(line)
			continue
		}
		if currentTitle != "" {
			current.WriteString(line)
		}
	}
	flush()
	return sections
}

// GuideTopics returns every top-level section of the embedded guide in order.
func GuideTopics() []GuideTopic {
	parsed := parseGuideSections(guide)
	out := make([]GuideTopic, len(parsed))
	for i, section := range parsed {
		out[i] = section.topic
	}
	return out
}

// GuideSection looks up a single section by exact slug first, then by unambiguous prefix or
// substring match against slug or title (case-insensitive). Returns the section, any ambiguous
// matches when multiple sections match, and whether a single section was found.
func GuideSection(query string) (GuideTopic, string, []GuideTopic, bool) {
	needle := strings.ToLower(strings.TrimSpace(query))
	if needle == "" {
		return GuideTopic{}, "", nil, false
	}
	parsed := parseGuideSections(guide)
	for _, section := range parsed {
		if section.topic.Slug == needle {
			return section.topic, section.text, nil, true
		}
	}
	var prefix []guideSection
	for _, section := range parsed {
		if strings.HasPrefix(section.topic.Slug, needle) {
			prefix = append(prefix, section)
		}
	}
	if len(prefix) == 1 {
		return prefix[0].topic, prefix[0].text, nil, true
	}
	var matches []guideSection
	for _, section := range parsed {
		if strings.Contains(section.topic.Slug, needle) || strings.Contains(strings.ToLower(section.topic.Title), needle) {
			matches = append(matches, section)
		}
	}
	if len(matches) == 1 {
		return matches[0].topic, matches[0].text, nil, true
	}
	ambiguous := make([]GuideTopic, len(matches))
	for i, section := range matches {
		ambiguous[i] = section.topic
	}
	return GuideTopic{}, "", ambiguous, false
}
