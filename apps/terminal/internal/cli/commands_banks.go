package cli

import (
	"context"
	"strings"

	"github.com/Gant-Street/rastrata/apps/terminal/internal/api"
)

// Hosted bank connections (Stripe Financial Connections): inspect linked accounts, bind an account
// to the chart of accounts, or stop importing from it.
//
//	rastrata banks status
//	rastrata banks book BANK_ACCOUNT_ID --account ID|CODE|NAME [--start-on YYYY-MM-DD]
//	rastrata banks unbook BANK_ACCOUNT_ID
func init() {
	Register(Command{
		Name:    "banks status",
		Summary: "Show connected bank accounts, their chart mappings, and held transactions: banks status",
		Run:     runBanksStatus,
	})
	Register(Command{
		Name:    "banks book",
		Summary: "Map a connected bank account to a chart account: banks book BANK_ACCOUNT_ID --account ID|CODE|NAME [--start-on YYYY-MM-DD]",
		Run:     runBanksBook,
	})
	Register(Command{
		Name:    "banks unbook",
		Summary: "Stop importing transactions from a connected bank account: banks unbook BANK_ACCOUNT_ID",
		Run:     runBanksUnbook,
	})
}

const (
	banksStatusUsage = "banks status"
	banksBookUsage   = "banks book BANK_ACCOUNT_ID --account ID|CODE|NAME [--start-on YYYY-MM-DD]"
	banksUnbookUsage = "banks unbook BANK_ACCOUNT_ID"
)

func runBanksStatus(r Runner, ctx context.Context, o Options, c *api.Client) int {
	if len(o.Args) != 2 {
		return r.localError(o, "usage_error", "banks status takes no arguments. Use "+banksStatusUsage, 2)
	}
	if name, bad := flagsOutside(o); bad {
		return r.localError(o, "usage_error", unknownOptionWithSuggestion(name, nil)+". Use "+banksStatusUsage, 2)
	}
	response, err := c.Call(ctx, "banks.status", map[string]any{}, "")
	return r.result(o, response, err, "")
}

func runBanksBook(r Runner, ctx context.Context, o Options, c *api.Client) int {
	if len(o.Args) != 3 {
		return r.localError(o, "usage_error", "Give the connected bank account ID. Use "+banksBookUsage, 2)
	}
	if name, bad := flagsOutside(o, "account", "start-on"); bad {
		return r.localError(o, "usage_error", unknownOptionWithSuggestion(name, []string{"account", "start-on"})+". Use "+banksBookUsage, 2)
	}
	if !rejectBareFlags(r, o, banksBookUsage, "account", "start-on") {
		return 2
	}
	want := strings.TrimSpace(o.Flags["account"])
	if want == "" {
		return r.localError(o, "usage_error", "--account is required. Use "+banksBookUsage, 2)
	}
	accounts, exit := r.listChart(ctx, o, c)
	if exit >= 0 {
		return exit
	}
	account, problem := importAccount(accounts, want)
	if problem != "" {
		return r.localError(o, "usage_error", problem+". Use "+banksBookUsage, 2)
	}
	input := map[string]any{
		"account":         o.Args[2],
		"ledgerAccountId": account.ID,
	}
	if startOn, given := o.Flags["start-on"]; given {
		input["startOn"] = strings.TrimSpace(startOn)
	}
	operationID := o.OperationID
	if operationID == "" {
		operationID = api.NewOperationID()
	}
	r.announceRetained(o, operationID, "banks.book")
	response, err := c.Call(ctx, "banks.book", input, operationID)
	return r.result(o, response, err, "")
}

func runBanksUnbook(r Runner, ctx context.Context, o Options, c *api.Client) int {
	if len(o.Args) != 3 {
		return r.localError(o, "usage_error", "Give the connected bank account ID. Use "+banksUnbookUsage, 2)
	}
	if name, bad := flagsOutside(o); bad {
		return r.localError(o, "usage_error", unknownOptionWithSuggestion(name, nil)+". Use "+banksUnbookUsage, 2)
	}
	operationID := o.OperationID
	if operationID == "" {
		operationID = api.NewOperationID()
	}
	r.announceRetained(o, operationID, "banks.unbook")
	response, err := c.Call(ctx, "banks.unbook", map[string]any{"account": o.Args[2]}, operationID)
	return r.result(o, response, err, "")
}
