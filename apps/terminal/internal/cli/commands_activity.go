package cli

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/Gant-Street/rastrata/apps/terminal/internal/api"
)

func readActivityInput(stdin io.Reader, source string) (map[string]any, error) {
	reader := stdin
	if source != "-" {
		file, err := os.Open(source)
		if err != nil {
			return nil, err
		}
		defer file.Close()
		reader = file
	}
	if reader == nil {
		return nil, errors.New("no input available for --input -")
	}
	raw, err := io.ReadAll(reader)
	if err != nil {
		return nil, err
	}
	var out map[string]any
	if err := json.Unmarshal(raw, &out); err != nil || out == nil {
		return nil, errors.New("input must be one JSON object")
	}
	return out, nil
}

func init() {
	Register(Command{
		Name:    "activity",
		Summary: "Read posted activity for one account: activity [ACCOUNT_ID] [--account ID] [--from YYYY-MM-DD] [--to YYYY-MM-DD] [--as-of YYYY-MM-DD] [--page N]",
		Run:     runActivity,
	})
}

func runActivity(r Runner, ctx context.Context, o Options, c *api.Client) int {
	const usage = "activity [ACCOUNT_ID] [--account ID] [--from YYYY-MM-DD] [--to YYYY-MM-DD] [--as-of YYYY-MM-DD] [--page N]"
	if o.Input != "" {
		if len(o.Args) != 1 || len(o.Flags) > 0 {
			return agentUsage(r, o, "activity with --input takes no extra arguments or options", usage)
		}
		input, err := readActivityInput(r.Input, o.Input)
		if err != nil {
			return r.localError(o, "usage_error", err.Error(), 2)
		}
		if o.AsOf != "" {
			if _, has := input["asOf"]; !has {
				input["asOf"] = o.AsOf
			}
		}
		if o.Revision != "" {
			if _, has := input["revision"]; !has {
				input["revision"] = o.Revision
			}
		}
		response, err := c.Call(ctx, "activity.get", input, "")
		return r.result(o, response, err, "")
	}

	if problem := flagProblem(o, []string{"account", "from", "to", "page"}, []string{"account", "from", "to", "page"}); problem != "" {
		return agentUsage(r, o, problem, usage)
	}
	if len(o.Args) > 2 {
		return agentUsage(r, o, "activity takes at most one account ID", usage)
	}
	accountID := strings.TrimSpace(o.Flags["account"])
	if len(o.Args) == 2 {
		if accountID != "" {
			return agentUsage(r, o, "give the account ID once, either positionally or with --account", usage)
		}
		accountID = strings.TrimSpace(o.Args[1])
	}
	if accountID == "" {
		return agentUsage(r, o, "name an account ID (for example: rastrata activity 1000)", usage)
	}

	today := time.Now().Format("2006-01-02")
	toDate := strings.TrimSpace(o.Flags["to"])
	asOf := strings.TrimSpace(o.AsOf)
	if toDate == "" {
		if asOf != "" {
			toDate = asOf
		} else {
			toDate = today
		}
	}
	if asOf == "" {
		asOf = toDate
	}
	fromDate := strings.TrimSpace(o.Flags["from"])
	if fromDate == "" {
		year := toDate
		if len(year) >= 4 {
			year = year[:4]
		} else {
			year = today[:4]
		}
		fromDate = year + "-01-01"
		if fromDate > toDate {
			fromDate = toDate
		}
	}

	input := map[string]any{
		"accountId": accountID,
		"from":      fromDate,
		"to":        toDate,
		"asOf":      asOf,
	}
	if o.Revision != "" {
		input["revision"] = o.Revision
	}
	if rawPage, given := o.Flags["page"]; given {
		n, err := strconv.Atoi(strings.TrimSpace(rawPage))
		if err != nil || n < 1 {
			return agentUsage(r, o, fmt.Sprintf("--page must be a positive whole number (got %q)", rawPage), usage)
		}
		input["page"] = n
	}

	response, err := c.Call(ctx, "activity.get", input, "")
	return r.result(o, response, err, "")
}
