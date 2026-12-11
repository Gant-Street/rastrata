package api

import (
	"context"
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// The Stripe key the owner pastes is kept by the service in a private file of its own. The CLI must
// not keep it too: a journal of requests is a place a secret would sit long after it was sent.

func journalFixtureStripeKey() string {
	// Built at run time, so the source holds nothing key-shaped.
	return strings.Join([]string{"rk", "live", "JOURNALFixtureIsNotARealKey0000"}, "_")
}

func TestThePastedStripeKeyIsNeverWrittenToTheRequestJournal(t *testing.T) {
	directory := t.TempDir()
	key := journalFixtureStripeKey()
	var received string
	client := testClient(t, func(w http.ResponseWriter, r *http.Request) {
		var request Request
		_ = json.NewDecoder(r.Body).Decode(&request)
		received = string(request.Input)
		if entries, _ := os.ReadDir(directory); len(entries) != 0 {
			t.Errorf("the key was written to the journal before it was sent: %v", entries)
		}
		reply := `{"key":{"present":true,"source":"file","ending":"0000","mode":"live","restricted":true,"problem":null,"warning":null},"account":{"id":"acct_1Fixture","displayName":null,"defaultCurrency":"USD","timeZone":null}}`
		_ = json.NewEncoder(w).Encode(Response{Version: Version, BookID: "local-book", OK: true, OperationID: request.OperationID, Data: json.RawMessage(reply)})
	})
	client.Journal = &Journal{Directory: directory}
	if _, err := client.Call(context.Background(), "stripe.connectKey", map[string]any{"key": key}, ""); err != nil {
		t.Fatalf("connect failed: %v", err)
	}
	if !strings.Contains(received, key) {
		t.Fatal("the service must receive the key")
	}
	// The request is never kept. What may be is the reply, which holds how the key ends and nothing more.
	entries, _ := os.ReadDir(directory)
	for _, entry := range entries {
		if strings.HasSuffix(entry.Name(), ".request.json") {
			t.Fatalf("the request was journaled: %s", entry.Name())
		}
		data, _ := os.ReadFile(filepath.Join(directory, entry.Name()))
		if strings.Contains(string(data), key) {
			t.Fatalf("%s holds the key", entry.Name())
		}
	}
}
