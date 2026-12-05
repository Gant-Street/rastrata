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
				"openingBalance": "-7695.98",
				"closingBalance": "-2305.60",
				"totalDebit":     "7801.51",
				"totalCredit":    "2411.13",
				"netChange":      "5390.38",
				"count":          2,
				"page":           1,
				"pageSize":       50,
				"rows": []map[string]any{
					{"journalId": "j1", "postingId": "p1", "date": "2026-11-20", "narration": "Automatic monthly payment", "debit": "7695.98", "credit": "0.00", "runningBalance": "0.00"},
					{"journalId": "j2", "postingId": "p2", "date": "2026-12-01", "narration": "LOB.COM", "debit": "0.00", "credit": "2000.00", "runningBalance": "-2000.00"},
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
	for _, want := range []string{"2020  Ramp Card", "Opening -7,695.98", "Closing -2,305.60", "Automatic monthly payment", "7,695.98", "LOB.COM", "2,000.00"} {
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
						"line":            map[string]any{"kind": "event", "provider": "stripe", "accountKey": "stripe:1", "rawIndex": 0, "date": "2026-12-03", "amount": "14.26", "currency": "USD", "description": "Stripe charge ch_1"},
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

func TestDogfoodedRenderersBookCalendarRulesAndReconcileHeader(t *testing.T) {
	theme := buildLedgerTheme(false, true, 80)

	// 1. book get shows Calendar through 2026 instead of Fiscal year 2000.
	bookRaw := json.RawMessage(`{"enabled":true,"bookId":"local-book","mode":"hosted","setup":{"name":"Gant Street LLC","currency":"USD","fiscalYear":2000,"fiscalYearStartMonth":1,"calendarThrough":2026,"booksStartOn":"2025-04-11","periodModel":"monthly","basis":"cash","accounts":[{"code":"1000","name":"Cash","role":"asset"}]},"head":{"sequence":"538","bookRevision":"538","chainHash":"abc"}}`)
	bookOut, ok := renderBookText(theme, bookRaw)
	if !ok || !strings.Contains(bookOut, "January start, monthly (through 2026)") || strings.Contains(bookOut, "2000 (monthly)") || strings.Contains(bookOut, "Accounts") {
		t.Fatalf("unexpected book get output:\n%s", bookOut)
	}

	// 2. rules create renders Swiss-ledger KV instead of JSON.
	ruleRaw := json.RawMessage(`{"id":"r_1","status":"active","priority":1,"revision":1,"name":"Lob.com","enabled":true,"accountIds":[],"match":"all","conditions":[{"field":"description","operator":"wholeWord","value":"lob"},{"field":"direction","operator":"is","value":"out"}],"groups":[],"action":{"kind":"categorize","accountId":"5000"},"createdBy":{"kind":"agent","name":"Agent"},"createdAt":"2026-12-04T00:00:00Z","updatedBy":{"kind":"agent","name":"Agent"},"updatedAt":"2026-12-04T00:00:00Z","problems":[]}`)
	ruleOut, ok := renderRuleRecordText(theme, "create", ruleRaw)
	if !ok || !strings.Contains(ruleOut, "Lob.com") || !strings.Contains(ruleOut, "categorize -> 5000") || strings.Contains(ruleOut, `"createdBy"`) {
		t.Fatalf("unexpected rule create output:\n%s", ruleOut)
	}

	// 3. reconcile status does not clip UNCLEARED header at 80 columns.
	recRaw := json.RawMessage(`{"accounts":[{"account":{"id":"1000","code":"1000","name":"Checking Account 0730","role":"asset"},"lastReconciledDate":"2026-11-28","unclearedCount":5,"bookBalance":"2166.52"}]}`)
	recOut, ok := renderReconcileStatusText(theme, recRaw)
	if !ok || !strings.Contains(recOut, "UNCLEARED") || strings.Contains(recOut, "UNCLE…") {
		t.Fatalf("reconcile status clipped header at 80 cols:\n%s", recOut)
	}
}
