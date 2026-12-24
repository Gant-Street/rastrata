package cli

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestActivityCommandAcceptsAccountAndDateFlagsAndRendersLedgerTable(t *testing.T) {
	var gotInput map[string]any
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Input map[string]any `json:"input"`
		}
		_ = json.NewDecoder(r.Body).Decode(&req)
		gotInput = req.Input
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"version": "rastrata-application-v1", "bookId": "local-book", "ok": true,
			"data": map[string]any{
				"account":        map[string]any{"id": "2020", "code": "2020", "name": "Ramp Card", "role": "liability", "normalSide": "credit"},
				"currency":       "USD",
				"basis":          "cash",
				"asOf":           "2026-12-04",
				"from":           "2026-11-20",
				"to":             "2026-12-04",
				"reportFrom":     "2026-01-01",
				"revision":       "538",
				"populationHash": strings.Repeat("a", 64),
				"balanceKind":    "cumulative",
				"openingBalance": "-4120.40",
				"closingBalance": "-2030.65",
				"totalDebit":     "4250.00",
				"totalCredit":    "2160.25",
				"netChange":      "2089.75",
				"count":          2,
				"page":           1,
				"pageSize":       50,
				"rows": []map[string]any{
					{"journalId": "j1", "postingId": "p1", "date": "2026-11-20", "narration": "Automatic monthly payment", "debit": "4120.40", "credit": "0.00", "runningBalance": "0.00", "otherAccount": map[string]any{"id": "1000", "code": "1000", "name": "Business checking"}, "otherAccountCount": 1, "reconcileStatus": "reconciled"},
					{"journalId": "j2", "postingId": "p2", "date": "2026-12-02", "narration": "MAILWELL.COM", "debit": "0.00", "credit": "1980.00", "runningBalance": "-1980.00", "otherAccountCount": 2, "reconcileStatus": "cleared"},
				},
			},
		})
	}))
	t.Cleanup(srv.Close)

	var out, diag bytes.Buffer
	exit := Runner{Output: &out, Diagnostics: &diag}.Run(context.Background(), []string{
		"--endpoint", srv.URL, "activity", "2020", "--from", "2026-11-20", "--to", "2026-12-04", "--format", "text",
	})
	if exit != 0 {
		t.Fatalf("activity failed: exit=%d out=%s diag=%s", exit, out.String(), diag.String())
	}
	if gotInput["accountId"] != "2020" || gotInput["from"] != "2026-11-20" || gotInput["to"] != "2026-12-04" || gotInput["asOf"] != "2026-12-04" {
		t.Fatalf("unexpected activity input sent: %#v", gotInput)
	}
	for _, want := range []string{"2020  Ramp Card", "Opening -4,120.40", "Closing -2,030.65", "Automatic monthly", "4,120.40", "MAILWELL.COM", "1,980.00", "ACCOUNT", "CLR", "1000 Busine", "Split"} {
		if !strings.Contains(out.String(), want) {
			t.Errorf("activity text missing %q:\n%s", want, out.String())
		}
	}
}

func TestInboxListAcceptsAccountFlagAndRendersCoveredState(t *testing.T) {
	var gotFilter map[string]any
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Input map[string]any `json:"input"`
		}
		_ = json.NewDecoder(r.Body).Decode(&req)
		if f, ok := req.Input["filter"].(map[string]any); ok {
			gotFilter = f
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"version": "rastrata-application-v1", "bookId": "local-book", "ok": true,
			"data": map[string]any{
				"items": []map[string]any{
					{
						"id": "it_cov", "status": "new",
						"line":            map[string]any{"kind": "event", "provider": "stripe", "accountKey": "stripe:1", "rawIndex": 0, "date": "2026-12-03", "amount": "12.35", "currency": "USD", "description": "Stripe charge ch_1"},
						"ledgerAccountId": "1100",
						"batchId":         "bt_1",
						"flags":           []string{},
						"proposalCount":   0,
						"ingestedAt":      "2026-12-03T12:00:00.000Z",
						"coveredBy":       map[string]any{"providerId": "po_1", "itemId": "it_po", "status": "proposed"},
					},
				},
				"count": 1, "page": 1, "pageSize": 50,
				"counts": map[string]any{"total": 1, "new": 1, "proposed": 0, "drafted": 0, "posted": 0, "excluded": 0, "toReview": 0, "covered": 1, "postable": 0, "beforeCutover": 0},
			},
		})
	}))
	t.Cleanup(srv.Close)

	var out, diag bytes.Buffer
	exit := Runner{Output: &out, Diagnostics: &diag}.Run(context.Background(), []string{
		"--endpoint", srv.URL, "inbox", "list", "--account", "1040", "--format", "text",
	})
	if exit != 0 {
		t.Fatalf("inbox list --account failed: exit=%d diag=%s", exit, diag.String())
	}
	if gotFilter["ledgerAccountId"] != "1040" {
		t.Fatalf("expected ledgerAccountId=1040, got %#v", gotFilter)
	}
	if !strings.Contains(out.String(), "covered") || strings.Contains(out.String(), "■ new") {
		t.Fatalf("covered item should render as covered, not ■ new:\n%s", out.String())
	}
}

func TestInboxListReadsAPayoutByTheNameTheBooksGiveIt(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"version": "rastrata-application-v1", "bookId": "local-book", "ok": true,
			"data": map[string]any{
				"items": []map[string]any{
					{
						"id": "it_po", "status": "proposed",
						"line":            map[string]any{"kind": "event", "provider": "stripe", "accountKey": "stripe:1", "providerId": "po_1QZ9ExampleAbCdEf", "rawIndex": 0, "date": "2026-09-18", "amount": "227.22", "currency": "USD", "description": "Stripe payout po_1QZ9ExampleAbCdEf (4 transactions)", "name": "Stripe payout, 4 sales"},
						"ledgerAccountId": nil,
						"batchId":         "bt_1",
						"flags":           []string{},
						"proposalCount":   1,
						"ingestedAt":      "2026-09-18T12:00:00.000Z",
					},
				},
				"count": 1, "page": 1, "pageSize": 50,
				"counts": map[string]any{"total": 1, "new": 0, "proposed": 1, "drafted": 0, "posted": 0, "excluded": 0, "toReview": 1, "covered": 0, "postable": 0, "beforeCutover": 0},
			},
		})
	}))
	t.Cleanup(srv.Close)

	var out, diag bytes.Buffer
	exit := Runner{Output: &out, Diagnostics: &diag}.Run(context.Background(), []string{
		"--endpoint", srv.URL, "inbox", "list", "--format", "text",
	})
	if exit != 0 {
		t.Fatalf("inbox list failed: exit=%d diag=%s", exit, diag.String())
	}
	if !strings.Contains(out.String(), "Stripe payout, 4 sales") || strings.Contains(out.String(), "po_1QZ9ExampleAbCdEf (4") {
		t.Fatalf("a payout should read by its name, not Stripe's id:\n%s", out.String())
	}
}

func TestDogfoodedRenderersBookCalendarRulesAndReconcileHeader(t *testing.T) {
	theme := buildLedgerTheme(false, true, 80)

	// 1. book get shows Calendar through 2026 instead of Fiscal year 2000.
	bookRaw := json.RawMessage(`{"enabled":true,"bookId":"local-book","mode":"hosted","setup":{"name":"Gant Street LLC","currency":"USD","fiscalYear":2000,"fiscalYearStartMonth":1,"calendarThrough":2026,"booksStartOn":"2025-04-11","periodModel":"monthly","basis":"cash","accounts":[{"code":"1000","name":"Cash","role":"asset"}]},"head":{"sequence":"538","bookRevision":"538","chainHash":"abc"}}`)
	bookOut, ok := renderBookText(theme, bookRaw)
	if !ok || !strings.Contains(bookOut, "January start, monthly (through 2026)") || strings.Contains(bookOut, "2000 (monthly)") || strings.Contains(bookOut, "Accounts") {
		t.Fatalf("unexpected book get output:\n%s", bookOut)
	}

	// 2. rules create renders Swiss-ledger KV instead of JSON.
	ruleRaw := json.RawMessage(`{"id":"r_1","status":"active","priority":1,"revision":1,"name":"Mailwell.com","enabled":true,"accountIds":[],"match":"all","conditions":[{"field":"description","operator":"wholeWord","value":"mailwell"},{"field":"direction","operator":"is","value":"out"}],"groups":[],"action":{"kind":"categorize","accountId":"5000"},"createdBy":{"kind":"agent","name":"Agent"},"createdAt":"2026-12-04T00:00:00Z","updatedBy":{"kind":"agent","name":"Agent"},"updatedAt":"2026-12-04T00:00:00Z","problems":[]}`)
	ruleOut, ok := renderRuleRecordText(theme, "create", ruleRaw)
	if !ok || !strings.Contains(ruleOut, "Mailwell.com") || !strings.Contains(ruleOut, "categorize -> 5000") || strings.Contains(ruleOut, `"createdBy"`) {
		t.Fatalf("unexpected rule create output:\n%s", ruleOut)
	}

	// 3. reconcile status does not clip UNCLEARED header at 80 columns.
	recRaw := json.RawMessage(`{"accounts":[{"account":{"id":"1000","code":"1000","name":"Checking Account 4417","role":"asset"},"lastReconciledDate":"2026-11-28","unclearedCount":5,"bookBalance":"2240.10"}]}`)
	recOut, ok := renderReconcileStatusText(theme, recRaw)
	if !ok || !strings.Contains(recOut, "UNCLEARED") || strings.Contains(recOut, "UNCLE…") {
		t.Fatalf("reconcile status clipped header at 80 cols:\n%s", recOut)
	}
}

func TestActivityTextNamesTheOtherSideAndTheStatusInWordsWhenThereIsRoom(t *testing.T) {
	data := []byte(`{"account":{"id":"1000","code":"1000","name":"Business checking","role":"asset","normalSide":"debit"},
		"currency":"USD","basis":"cash","asOf":"2026-03-31","from":"2026-03-01","to":"2026-03-31","reportFrom":"2026-01-01",
		"revision":"9","populationHash":"` + strings.Repeat("a", 64) + `","balanceKind":"cumulative","openingBalance":"0.00",
		"closingBalance":"11768.60","totalDebit":"12000.00","totalCredit":"231.40","netChange":"11768.60","count":3,"page":1,"pageSize":25,
		"rows":[
		 {"journalId":"j1","postingId":"p1","date":"2026-03-01","narration":"Opening balances","debit":"12000.00","credit":"0.00","runningBalance":"12000.00","otherAccount":{"id":"3000","code":"3000","name":"Opening balance equity"},"otherAccountCount":1,"reconcileStatus":"reconciled"},
		 {"journalId":"j2","postingId":"p2","date":"2026-03-20","narration":"LINEAR ORBIT","debit":"0.00","credit":"19.00","runningBalance":"11981.00","otherAccount":{"id":"6100","code":"6100","name":"Software"},"otherAccountCount":1,"reconcileStatus":"cleared"},
		 {"journalId":"j3","postingId":"p3","date":"2026-03-21","narration":"HARBOR SUPPLY CO","debit":"0.00","credit":"212.40","runningBalance":"11768.60","otherAccountCount":2,"reconcileStatus":"unreconciled"}]}`)
	for _, width := range []int{108, 84} {
		out, ok := renderActivityText(buildLedgerTheme(false, false, width), data)
		if !ok {
			t.Fatalf("width %d: not rendered", width)
		}
		wants := []string{"ACCOUNT", "3000 Openin", "6100 Softwa", "Split", "12,000.00", "11,768.60"}
		if width == 108 {
			wants = append(wants, "STATUS", "Reconciled", "Cleared", "3000 Opening balance equity")
		} else {
			wants = append(wants, "CLR")
		}
		for _, want := range wants {
			if !strings.Contains(out, want) {
				t.Errorf("width %d: missing %q:\n%s", width, want, out)
			}
		}
		// No line is wider than the terminal, and no amount is broken over two lines.
		for _, line := range strings.Split(out, "\n") {
			if len([]rune(line)) > width {
				t.Errorf("width %d: line too wide (%d): %q", width, len([]rune(line)), line)
			}
		}
		if strings.Contains(out, "12,000.\n") || strings.Contains(out, "11,768.\n") {
			t.Errorf("width %d: an amount wraps:\n%s", width, out)
		}
		// A line on no statement says nothing.
		if strings.Contains(out, "Unreconciled") {
			t.Errorf("width %d: a line on no statement should say nothing:\n%s", width, out)
		}
	}
}

func TestActivityTextFromAnOlderServiceHasNeitherColumn(t *testing.T) {
	data := []byte(`{"account":{"id":"5000","code":"5000","name":"Expense","role":"expense","normalSide":"debit"},
		"currency":"USD","basis":"cash","asOf":"2026-03-31","from":"2026-03-01","to":"2026-03-31","reportFrom":"2026-01-01",
		"revision":"9","populationHash":"` + strings.Repeat("a", 64) + `","balanceKind":"fiscalYearToDate","openingBalance":"0.00",
		"closingBalance":"19.00","totalDebit":"19.00","totalCredit":"0.00","netChange":"19.00","count":1,"page":1,"pageSize":25,
		"rows":[{"journalId":"j2","postingId":"p2","date":"2026-03-20","narration":"LINEAR ORBIT","debit":"19.00","credit":"0.00","runningBalance":"19.00"}]}`)
	out, ok := renderActivityText(buildLedgerTheme(false, false, 84), data)
	if !ok || strings.Contains(out, "ACCOUNT") || strings.Contains(out, "STATUS") || strings.Contains(out, "CLR") {
		t.Fatalf("an older reply has neither column:\n%s", out)
	}
}
