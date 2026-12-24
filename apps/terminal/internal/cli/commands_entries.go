package cli

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/Gant-Street/rastrata/apps/terminal/internal/api"
)

// The entries lane's commands: taking posted Inbox lines back, changing the account of posted
// transactions, and the business name and display settings. Every command prints the application's JSON
// envelope.
//
//	rastrata inbox undo IT_ID... [--reason=TEXT]
//	rastrata inbox recategorize (IT_ID... | --journal=ID,ID | filter options | --all) --account=ID
//	                            [--from-account=ID] [--reason=TEXT] [--dry-run] [--expect=N] [--limit=N] [--after=ID]
//	rastrata book update [--name=TEXT] [--date-format=medium|numeric|iso]
//	                     [--show-account-numbers=true|false] [--accept=post|draft]
//	                     [--policies-file=FILE|- | --clear-policies]
//
// Write flags as --name=value: a flag followed by a bare word would take the word as its value.
func init() {
	Register(Command{
		Name:    "inbox undo",
		Summary: "Take posted lines back (reverse each entry and return the line to review): inbox undo ITEM_ID... [--reason=TEXT]",
		Run:     runInboxUndo,
	})
	Register(Command{
		Name:    "inbox recategorize",
		Summary: "Move posted transactions to another account (reverse, categorize, post): inbox recategorize (ITEM_ID... | --journal=ID,ID | filter) --account=ID [--from-account=ID] [--reason=TEXT] [--dry-run]",
		Run:     runInboxRecategorize,
	})
	Register(Command{
		Name:    "book update",
		Summary: "Rename the business or change preferences, legal entity details, and accounting policies: book update [--name=TEXT] [--date-format=medium|numeric|iso] [--show-account-numbers=true|false] [--accept=post|draft] [--legal-name=TEXT] [--ein=XX-XXXXXXX] [--entity-type=TYPE] [--formation-state=XX] [--contact-email=EMAIL] [--address-line1=TEXT ...] [--policies-file=FILE|- | --clear-policies]",
		Run:     runBookUpdate,
	})
	Register(Command{
		Name:    "entries annotate",
		Summary: "Attach notes, references, payee attribution, tax tags, business-use %, or receipts to a posted journal entry: entries annotate JOURNAL_ID [--workpaper=TEXT | --workpaper-file=FILE] [--external-ref=TEXT] [--payee=ID] [--tax-tag=TAG] [--business-pct=0..100] [--attach=FILE] [--attach-kind=receipt|invoice|check_image|contract|other] [--attach-summary=TEXT] [--clear=FIELDS]",
		Run:     runEntriesAnnotate,
	})
	Register(Command{
		Name:    "entries annotation",
		Summary: "Read merged substantiation and attached receipts for a posted journal entry: entries annotation JOURNAL_ID",
		Run:     runEntriesAnnotation,
	})
	Register(Command{
		Name:    "entries evidence",
		Summary: "Download an attached receipt or invoice by SHA-256: entries evidence SHA256 --out=FILE",
		Run:     runEntriesEvidence,
	})
}

func runInboxUndo(r Runner, ctx context.Context, o Options, c *api.Client) int {
	const usage = "inbox undo ITEM_ID... [--reason=TEXT]"
	allowed := []string{"reason"}
	if problem := inboxFlagProblem(o, allowed, inboxValued(allowed)); problem != "" {
		return inboxUsage(r, o, problem, usage)
	}
	ids := o.Args[2:]
	if len(ids) == 0 {
		return inboxUsage(r, o, "name the lines to undo: one or more item ids", usage)
	}
	if len(ids) > 100 {
		return inboxUsage(r, o, "undo takes at most 100 lines in one call", usage)
	}
	input := map[string]any{"itemIds": ids}
	if reason, given := o.Flags["reason"]; given {
		input["reason"] = strings.TrimSpace(reason)
	}
	return inboxCall(r, ctx, o, c, "inbox.undo", input)
}

// inboxBare reads a flag that takes no value: --dry-run alone, or --dry-run=true.
func inboxBare(o Options, name string) (bool, error) {
	value, given := o.Flags[name]
	if !given {
		return false, nil
	}
	if value != "true" && value != "" {
		return false, fmt.Errorf("--%s takes no value", name)
	}
	return true, nil
}

func runInboxRecategorize(r Runner, ctx context.Context, o Options, c *api.Client) int {
	const usage = "inbox recategorize (ITEM_ID... | --journal=ID,ID | filter | --all) --account=ID [--from-account=ID] [--reason=TEXT] [--dry-run] [--expect=N] [--limit=N] [--after=ID]"
	allowed := inboxActionFlags("journal", "account", "from-account", "reason", "dry-run", "after")
	if problem := inboxFlagProblem(o, allowed, inboxValued(allowed)); problem != "" {
		return inboxUsage(r, o, problem, usage)
	}
	account := strings.TrimSpace(o.Flags["account"])
	if account == "" {
		return inboxUsage(r, o, "say which account to move them to with --account=ID", usage)
	}
	var input map[string]any
	if journals, given := o.Flags["journal"]; given {
		ids := inboxList(journals)
		if len(ids) == 0 {
			return inboxUsage(r, o, "--journal needs the ids of the entries", usage)
		}
		if len(ids) > 500 {
			return inboxUsage(r, o, "a call takes at most 500 entries", usage)
		}
		if len(o.Args) > 2 {
			return inboxUsage(r, o, "give item ids or --journal, not both", usage)
		}
		filter, err := inboxFilter(o)
		if err != nil {
			return inboxUsage(r, o, err.Error(), usage)
		}
		if filter != nil || o.Flags["all"] == "true" {
			return inboxUsage(r, o, "--journal names the transactions: leave the filter options out", usage)
		}
		if _, expects := o.Flags["expect"]; expects {
			return inboxUsage(r, o, "--expect goes with a filter, not with named entries", usage)
		}
		input = map[string]any{"journalIds": ids}
		if limit, given, err := inboxWholeNumber(o, "limit"); err != nil {
			return inboxUsage(r, o, err.Error(), usage)
		} else if given {
			input["limit"] = limit
		}
	} else {
		var err error
		if input, err = inboxSelection(o, usage); err != nil {
			return inboxUsage(r, o, err.Error(), usage)
		}
		if ids, named := input["itemIds"].([]string); named && len(ids) > 500 {
			return inboxUsage(r, o, "a call takes at most 500 transactions", usage)
		}
	}
	input["accountId"] = account
	if from, given := o.Flags["from-account"]; given {
		input["fromAccountId"] = from
	}
	if reason, given := o.Flags["reason"]; given {
		input["reason"] = strings.TrimSpace(reason)
	}
	if after, given := o.Flags["after"]; given {
		input["after"] = after
	}
	dry, err := inboxBare(o, "dry-run")
	if err != nil {
		return inboxUsage(r, o, err.Error(), usage)
	}
	if dry {
		input["dryRun"] = true
	}
	return inboxCall(r, ctx, o, c, "inbox.recategorize", input)
}

// bookBool reads a flag that must be the word true or false.
func bookBool(o Options, name string) (value, given bool, err error) {
	text, given := o.Flags[name]
	if !given {
		return false, false, nil
	}
	switch text {
	case "true":
		return true, true, nil
	case "false":
		return false, true, nil
	}
	return false, true, fmt.Errorf("--%s must be true or false", name)
}

func readPoliciesFile(r Runner, path string) ([]string, error) {
	var reader io.Reader = r.Input
	if path != "-" {
		file, err := os.Open(path)
		if err != nil {
			return nil, err
		}
		defer file.Close()
		reader = file
	}
	raw, err := io.ReadAll(io.LimitReader(reader, 16385))
	if err != nil {
		return nil, err
	}
	if len(raw) > 16384 {
		return nil, fmt.Errorf("policies file exceeds 16 KiB")
	}
	policies := make([]string, 0)
	for _, line := range strings.Split(strings.ReplaceAll(string(raw), "\r\n", "\n"), "\n") {
		trimmed := strings.TrimSpace(line)
		if trimmed != "" {
			policies = append(policies, trimmed)
		}
	}
	return policies, nil
}

func runBookUpdate(r Runner, ctx context.Context, o Options, c *api.Client) int {
	const usage = "book update [--name=TEXT] [--date-format=medium|numeric|iso] [--show-account-numbers=true|false] [--accept=post|draft] [--legal-name=TEXT|none] [--ein=XX-XXXXXXX|none] [--entity-type=TYPE|none] [--formation-state=XX|none] [--contact-email=EMAIL|none] [--address-line1=TEXT] [--address-line2=TEXT] [--address-city=TEXT] [--address-state=XX] [--address-postal-code=ZIP] [--address-country=US] [--policies-file=FILE|- | --clear-policies]; give only what changes"
	if len(o.Args) != 2 {
		return inboxUsage(r, o, "book update takes options only", usage)
	}
	allowed := []string{
		"name", "date-format", "show-account-numbers", "accept", "policies-file", "clear-policies",
		"legal-name", "ein", "entity-type", "formation-state", "contact-email",
		"address-line1", "address-line2", "address-city", "address-state", "address-postal-code", "address-country",
	}
	valued := []string{
		"name", "date-format", "accept", "policies-file",
		"legal-name", "ein", "entity-type", "formation-state", "contact-email",
		"address-line1", "address-line2", "address-city", "address-state", "address-postal-code", "address-country",
	}
	if problem := inboxFlagProblem(o, allowed, valued); problem != "" {
		return inboxUsage(r, o, problem, usage)
	}
	input := map[string]any{}
	if name, given := o.Flags["name"]; given {
		input["name"] = strings.TrimSpace(name)
	}
	if format, given := o.Flags["date-format"]; given {
		if format != "medium" && format != "numeric" && format != "iso" {
			return inboxUsage(r, o, "--date-format must be medium, numeric or iso", usage)
		}
		input["dateFormat"] = format
	}
	if accept, given := o.Flags["accept"]; given {
		if accept != "post" && accept != "draft" {
			return inboxUsage(r, o, "--accept must be post or draft", usage)
		}
		input["acceptMode"] = accept
	}
	if show, given, err := bookBool(o, "show-account-numbers"); err != nil {
		return inboxUsage(r, o, err.Error(), usage)
	} else if given {
		input["showAccountNumbers"] = show
	}
	entity := map[string]any{}
	for flag, field := range map[string]string{
		"legal-name":      "legalName",
		"ein":             "ein",
		"entity-type":     "entityType",
		"formation-state": "formationState",
		"contact-email":   "contactEmail",
	} {
		if raw, given := o.Flags[flag]; given {
			trimmed := strings.TrimSpace(raw)
			if trimmed == "none" {
				entity[field] = nil
			} else {
				entity[field] = trimmed
			}
		}
	}
	address := map[string]any{}
	for flag, field := range map[string]string{
		"address-line1":       "line1",
		"address-line2":       "line2",
		"address-city":        "city",
		"address-state":       "state",
		"address-postal-code": "postalCode",
		"address-country":     "country",
	} {
		if raw, given := o.Flags[flag]; given {
			address[field] = strings.TrimSpace(raw)
		}
	}
	if len(address) > 0 {
		entity["address"] = address
	}
	if len(entity) > 0 {
		input["entity"] = entity
	}
	clearPolicies, err := inboxBare(o, "clear-policies")
	if err != nil {
		return inboxUsage(r, o, err.Error(), usage)
	}
	policiesPath, hasPoliciesFile := o.Flags["policies-file"]
	if clearPolicies && hasPoliciesFile {
		return inboxUsage(r, o, "use --policies-file or --clear-policies, not both", usage)
	}
	if clearPolicies {
		input["policies"] = []string{}
	} else if hasPoliciesFile {
		policies, err := readPoliciesFile(r, policiesPath)
		if err != nil {
			return r.localError(o, "input_unavailable", err.Error(), 2)
		}
		input["policies"] = policies
	}
	if len(input) == 0 {
		return inboxUsage(r, o, "give something to change", usage)
	}
	return inboxCall(r, ctx, o, c, "book.update", input)
}

func detectEvidenceMediaType(path string, data []byte) (string, error) {
	switch strings.ToLower(filepath.Ext(path)) {
	case ".pdf":
		return "application/pdf", nil
	case ".jpg", ".jpeg":
		return "image/jpeg", nil
	case ".png":
		return "image/png", nil
	case ".webp":
		return "image/webp", nil
	case ".txt":
		return "text/plain", nil
	case ".json":
		return "application/json", nil
	}
	if len(data) >= 5 && string(data[:5]) == "%PDF-" {
		return "application/pdf", nil
	}
	if len(data) >= 3 && data[0] == 0xff && data[1] == 0xd8 && data[2] == 0xff {
		return "image/jpeg", nil
	}
	if len(data) >= 8 && string(data[:8]) == "\x89PNG\r\n\x1a\n" {
		return "image/png", nil
	}
	if len(data) >= 12 && string(data[:4]) == "RIFF" && string(data[8:12]) == "WEBP" {
		return "image/webp", nil
	}
	return "", fmt.Errorf("unsupported evidence file type %q (supported: .pdf, .jpg, .png, .webp, .txt, .json)", filepath.Ext(path))
}

func uploadEvidenceAttachment(ctx context.Context, c *api.Client, path, kind, summary string) (map[string]any, error) {
	if kind == "" {
		kind = "receipt"
	}
	switch kind {
	case "receipt", "invoice", "check_image", "contract", "other":
	default:
		return nil, fmt.Errorf("--attach-kind must be receipt, invoice, check_image, contract or other")
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	mediaType, err := detectEvidenceMediaType(path, data)
	if err != nil {
		return nil, err
	}
	name := filepath.Base(path)
	receipt, err := c.UploadEvidence(ctx, data, mediaType, name)
	if err != nil {
		return nil, err
	}
	att := map[string]any{
		"sha256":   receipt.SHA256,
		"kind":     kind,
		"filename": name,
	}
	if summary != "" {
		att["summary"] = summary
	}
	return att, nil
}

func readWorkpaperFile(r Runner, path string) (string, error) {
	var reader io.Reader = r.Input
	if path != "-" {
		file, err := os.Open(path)
		if err != nil {
			return "", err
		}
		defer file.Close()
		reader = file
	}
	raw, err := io.ReadAll(io.LimitReader(reader, 16001))
	if err != nil {
		return "", err
	}
	if len(raw) > 16000 {
		return "", fmt.Errorf("workpaper file exceeds 16,000 characters")
	}
	return string(raw), nil
}

func parseBusinessPctFlag(raw string) (int, error) {
	pct, err := strconv.Atoi(strings.TrimSpace(raw))
	if err != nil || pct < 0 || pct > 100 {
		return 0, fmt.Errorf("--business-pct must be a whole number from 0 to 100")
	}
	return pct, nil
}

func runEntriesAnnotate(r Runner, ctx context.Context, o Options, c *api.Client) int {
	const usage = "entries annotate JOURNAL_ID [--workpaper=TEXT] [--external-ref=TEXT] [--payee=ID] [--tax-tag=TAG] [--business-pct=0..100] [--attach=FILE] [--clear=FIELDS]"
	allowed := []string{"workpaper", "workpaper-file", "external-ref", "payee", "tax-tag", "business-pct", "attach", "attach-kind", "attach-summary", "clear"}
	if problem := inboxFlagProblem(o, allowed, allowed); problem != "" {
		return inboxUsage(r, o, problem, usage)
	}
	if len(o.Args) != 3 {
		return inboxUsage(r, o, "give one posted journal id", usage)
	}
	journalID := strings.TrimSpace(o.Args[2])
	if journalID == "" {
		return inboxUsage(r, o, "give one posted journal id", usage)
	}
	input := map[string]any{"journalId": journalID}

	_, hasWp := o.Flags["workpaper"]
	wpFile, hasWpFile := o.Flags["workpaper-file"]
	if hasWp && hasWpFile {
		return inboxUsage(r, o, "use --workpaper or --workpaper-file, not both", usage)
	}
	if hasWp {
		input["workpaper"] = o.Flags["workpaper"]
	} else if hasWpFile {
		text, err := readWorkpaperFile(r, wpFile)
		if err != nil {
			return r.localError(o, "input_unavailable", err.Error(), 2)
		}
		input["workpaper"] = text
	}
	if ref, given := o.Flags["external-ref"]; given {
		input["externalRef"] = ref
	}
	if payee, given := o.Flags["payee"]; given {
		input["payeeId"] = strings.TrimSpace(payee)
	}
	if tag, given := o.Flags["tax-tag"]; given {
		input["taxTag"] = strings.TrimSpace(tag)
	}
	if rawPct, given := o.Flags["business-pct"]; given {
		pct, err := parseBusinessPctFlag(rawPct)
		if err != nil {
			return inboxUsage(r, o, err.Error(), usage)
		}
		input["businessPct"] = pct
	}
	if clearRaw, given := o.Flags["clear"]; given {
		for _, field := range inboxList(clearRaw) {
			switch field {
			case "workpaper":
				input["workpaper"] = nil
			case "external-ref":
				input["externalRef"] = nil
			case "payee":
				input["payeeId"] = nil
			case "tax-tag":
				input["taxTag"] = nil
			case "business-pct":
				input["businessPct"] = nil
			default:
				return inboxUsage(r, o, fmt.Sprintf("unknown --clear field %q (use workpaper, external-ref, payee, tax-tag, business-pct)", field), usage)
			}
		}
	}
	if attachPath, given := o.Flags["attach"]; given {
		att, err := uploadEvidenceAttachment(ctx, c, attachPath, o.Flags["attach-kind"], o.Flags["attach-summary"])
		if err != nil {
			return r.result(o, api.Response{}, err, "")
		}
		input["attachments"] = []map[string]any{att}
	}
	if len(input) == 1 {
		return inboxUsage(r, o, "provide at least one annotation field, attachment, or --clear option", usage)
	}
	return inboxCall(r, ctx, o, c, "entries.annotate", input)
}

func runEntriesAnnotation(r Runner, ctx context.Context, o Options, c *api.Client) int {
	const usage = "entries annotation JOURNAL_ID"
	if problem := inboxFlagProblem(o, nil, nil); problem != "" {
		return inboxUsage(r, o, problem, usage)
	}
	if len(o.Args) != 3 {
		return inboxUsage(r, o, "give one posted journal id", usage)
	}
	return inboxCall(r, ctx, o, c, "entries.annotation", map[string]any{"journalId": strings.TrimSpace(o.Args[2])})
}

func runEntriesEvidence(r Runner, ctx context.Context, o Options, c *api.Client) int {
	const usage = "entries evidence SHA256 --out=FILE"
	allowed := []string{"out"}
	if problem := inboxFlagProblem(o, allowed, allowed); problem != "" {
		return inboxUsage(r, o, problem, usage)
	}
	if len(o.Args) != 3 {
		return inboxUsage(r, o, "give one 64-character evidence SHA-256", usage)
	}
	sha := strings.TrimSpace(o.Args[2])
	outPath := strings.TrimSpace(o.Flags["out"])
	if outPath == "" {
		return inboxUsage(r, o, "provide --out=FILE to write the downloaded evidence file", usage)
	}
	data, mediaType, filename, err := c.DownloadEvidence(ctx, sha)
	if err != nil {
		return r.result(o, api.Response{}, err, "")
	}
	if err := os.WriteFile(outPath, data, 0o600); err != nil {
		return r.localError(o, "output_unwritable", err.Error(), 2)
	}
	payload, _ := json.Marshal(map[string]any{
		"sha256":    sha,
		"mediaType": mediaType,
		"filename":  filename,
		"size":      len(data),
		"out":       outPath,
	})
	return r.result(o, api.Response{Version: api.Version, BookID: c.BookID, OK: true, Data: payload}, nil, "")
}
