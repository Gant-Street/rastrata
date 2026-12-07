package cli

import (
	"context"
	"encoding/json"
	"fmt"
	"sort"
	"strings"

	"github.com/Gant-Street/rastrata/apps/terminal/internal/api"
)

// The chart lane's commands: tagging accounts and, from templates, starting a book.
func init() {
	Register(Command{
		Name:    "accounts tag",
		Summary: "Set or clear an account's cash-flow class, tax line, role key or kind from a date",
		Run:     runAccountsTag,
	})
	Register(Command{
		Name:    "accounts tag-history",
		Summary: "Show dated tag changes for an account: accounts tag-history ACCOUNT_ID|CODE|NAME",
		Run:     runAccountsTagHistory,
	})
	Register(Command{
		Name:    "templates show",
		Summary: "Show a chart template for a basis and tax year; --setup prints a book.setup input",
		Run:     runTemplatesShow,
	})
	RegisterAlias("templates list", "templates.list")
	RegisterAlias("tax-lines list", "taxLines.list")
}

// unknownOptionWithSuggestion formats an unknown flag error with a closest-match suggestion when one exists.
func unknownOptionWithSuggestion(name string, allowed []string) string {
	if match := closestMatch(name, allowed); match != "" {
		return fmt.Sprintf("unknown option --%s; did you mean \"--%s\"?", name, match)
	}
	return "unknown option --" + name
}

// looksLikeAccountName reports whether ref contains characters never used in account IDs or codes
// (such as spaces or punctuation like '&' or '/'), indicating a human-readable account name.
func looksLikeAccountName(ref string) bool {
	return strings.ContainsAny(strings.TrimSpace(ref), " \t&/")
}

// resolveAccountByRef resolves an account by ID, code, or case-insensitive name using accounts.list.
func resolveAccountByRef(ctx context.Context, c *api.Client, ref string) (api.AccountRow, bool, error) {
	list, err := c.AccountsList(ctx, api.Empty{}, "")
	if err != nil {
		return api.AccountRow{}, false, err
	}
	want := strings.ToLower(strings.TrimSpace(ref))
	for _, pick := range []func(api.AccountRow) string{
		func(a api.AccountRow) string { return a.ID },
		func(a api.AccountRow) string { return a.Code },
		func(a api.AccountRow) string { return a.Name },
	} {
		var matches []api.AccountRow
		for _, account := range list.Accounts {
			if strings.ToLower(pick(account)) == want {
				matches = append(matches, account)
			}
		}
		if len(matches) == 1 {
			return matches[0], true, nil
		}
		if len(matches) > 1 {
			return api.AccountRow{}, false, fmt.Errorf("more than one account matches %q; use its account ID or code", ref)
		}
	}
	return api.AccountRow{}, false, nil
}

// flagsOutside returns the first flag that is not in allowed, so a typo is an error and not a
// silently ignored option.
func flagsOutside(o Options, allowed ...string) (string, bool) {
	known := map[string]bool{}
	for _, name := range allowed {
		known[name] = true
	}
	names := make([]string, 0, len(o.Flags))
	for name := range o.Flags {
		names = append(names, name)
	}
	sort.Strings(names)
	for _, name := range names {
		if !known[name] {
			return name, true
		}
	}
	return "", false
}

// accounts tag ACCOUNT_ID [--cash-flow-class CLASS] [--tax-line LINE] [--role-key KEY] [--kind bank|card]
// [--effective-on DATE]. A value of "none" clears that tag. Without --effective-on the tag starts
// on the date the account opened, so it covers the account's whole history; give a date to change
// a tag from then on and keep the earlier one before it.
func runAccountsTag(r Runner, ctx context.Context, o Options, c *api.Client) int {
	const usage = "Use accounts tag ACCOUNT_ID|CODE|NAME [--cash-flow-class CLASS] [--tax-line LINE] [--role-key KEY] [--kind bank|card] [--effective-on DATE]; none clears a tag"
	if len(o.Args) != 3 {
		return r.localError(o, "usage_error", usage, 2)
	}
	allowed := []string{"cash-flow-class", "tax-line", "role-key", "kind", "effective-on"}
	if name, bad := flagsOutside(o, allowed...); bad {
		return r.localError(o, "usage_error", unknownOptionWithSuggestion(name, allowed)+". "+usage, 2)
	}
	tags := map[string]any{}
	for flag, tag := range map[string]string{"cash-flow-class": "cashFlowClass", "tax-line": "taxLine", "role-key": "roleKey", "kind": "kind"} {
		value, given := o.Flags[flag]
		if !given {
			continue
		}
		if value == "true" || value == "" {
			return r.localError(o, "usage_error", "--"+flag+" needs a value (none clears it). "+usage, 2)
		}
		if value == "none" {
			tags[tag] = nil
		} else {
			tags[tag] = value
		}
	}
	if len(tags) == 0 {
		return r.localError(o, "usage_error", "Give at least one of --cash-flow-class, --tax-line, --role-key or --kind. "+usage, 2)
	}
	accountID := o.Args[2]
	effectiveOn := o.Flags["effective-on"]
	if effectiveOn == "" || looksLikeAccountName(accountID) {
		account, found, err := resolveAccountByRef(ctx, c, accountID)
		if err != nil {
			var apiErr *api.Error
			if strings.Contains(err.Error(), "more than one account matches") {
				return r.localError(o, "usage_error", err.Error(), 2)
			}
			_ = apiErr
			return r.result(o, api.Response{}, err, "")
		}
		if !found {
			return r.localError(o, "account_not_found", "No account has the id "+accountID+"; run accounts list to find it", 3)
		}
		accountID = account.ID
		if effectiveOn == "" {
			effectiveOn = account.OpenedOn
		}
	}
	operationID := o.OperationID
	if operationID == "" {
		operationID = api.NewOperationID()
	}
	r.announceRetained(o, operationID, "accounts.setTags")
	input := map[string]any{"accountId": accountID, "effectiveOn": effectiveOn, "tags": tags}
	response, err := c.Call(ctx, "accounts.setTags", input, operationID)
	if err == nil && !o.Quiet {
		var result api.AccountSetTagsResult
		if json.Unmarshal(response.Data, &result) == nil {
			for _, warning := range result.Warnings {
				fmt.Fprintln(r.Diagnostics, "Warning: "+warning)
			}
		}
	}
	return r.result(o, response, err, "")
}

func runAccountsTagHistory(r Runner, ctx context.Context, o Options, c *api.Client) int {
	const usage = "Use accounts tag-history ACCOUNT_ID|CODE|NAME"
	if len(o.Args) != 3 {
		return r.localError(o, "usage_error", usage, 2)
	}
	if name, bad := flagsOutside(o); bad {
		return r.localError(o, "usage_error", unknownOptionWithSuggestion(name, nil)+". "+usage, 2)
	}
	accountID := o.Args[2]
	if looksLikeAccountName(accountID) {
		account, found, err := resolveAccountByRef(ctx, c, accountID)
		if err != nil {
			if strings.Contains(err.Error(), "more than one account matches") {
				return r.localError(o, "usage_error", err.Error(), 2)
			}
			return r.result(o, api.Response{}, err, "")
		}
		if !found {
			return r.localError(o, "account_not_found", "No account matches "+accountID+"; run accounts list to find it", 3)
		}
		accountID = account.ID
	}
	response, err := c.Call(ctx, "accounts.tagHistory", map[string]any{"accountId": accountID}, "")
	return r.result(o, response, err, "")
}
