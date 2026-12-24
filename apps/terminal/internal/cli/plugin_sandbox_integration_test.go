package cli

import (
	"bytes"
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/hex"
	"encoding/json"
	"encoding/pem"
	"io"
	"math/big"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
)

// These tests run real plugins through `rastrata plugin sync`, the official Stripe and Ramp plugins
// and the three scaffolds, against a fake provider and a fake Rastrata service. Each one runs
// without a sandbox and, where this computer has one, inside it; the output and every request
// Rastrata receives must be the same both ways.

type fakeProviderRoute struct {
	contentType string
	body        string
}

// pluginTestTLS makes a certificate authority and a certificate for hosts signed by it.
func pluginTestTLS(t *testing.T, hosts []string) (tls.Certificate, []byte) {
	t.Helper()
	caKey, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	caTemplate := &x509.Certificate{
		SerialNumber:          big.NewInt(1),
		Subject:               pkix.Name{CommonName: "Rastrata plugin test CA"},
		NotBefore:             time.Now().Add(-time.Hour),
		NotAfter:              time.Now().Add(time.Hour),
		IsCA:                  true,
		BasicConstraintsValid: true,
		KeyUsage:              x509.KeyUsageCertSign,
	}
	caDER, err := x509.CreateCertificate(rand.Reader, caTemplate, caTemplate, &caKey.PublicKey, caKey)
	if err != nil {
		t.Fatal(err)
	}
	caCert, _ := x509.ParseCertificate(caDER)
	leafKey, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	leafTemplate := &x509.Certificate{
		SerialNumber: big.NewInt(2),
		Subject:      pkix.Name{CommonName: hosts[0]},
		DNSNames:     hosts,
		NotBefore:    time.Now().Add(-time.Hour),
		NotAfter:     time.Now().Add(time.Hour),
		KeyUsage:     x509.KeyUsageDigitalSignature,
		ExtKeyUsage:  []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},
	}
	leafDER, err := x509.CreateCertificate(rand.Reader, leafTemplate, caCert, &leafKey.PublicKey, caKey)
	if err != nil {
		t.Fatal(err)
	}
	return tls.Certificate{Certificate: [][]byte{leafDER}, PrivateKey: leafKey},
		pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: caDER})
}

// startFakeProvider serves routes over TLS for hosts. It returns its address and the CA to trust.
func startFakeProvider(t *testing.T, hosts []string, routes map[string]fakeProviderRoute) (string, []byte) {
	t.Helper()
	cert, caPEM := pluginTestTLS(t, hosts)
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	server := &http.Server{Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		key := r.Method + " https://" + r.Host + r.URL.RequestURI()
		route, ok := routes[key]
		if !ok {
			http.Error(w, "no fake route for "+key, http.StatusNotFound)
			return
		}
		contentType := route.contentType
		if contentType == "" {
			contentType = "application/json"
		}
		w.Header().Set("Content-Type", contentType)
		_, _ = io.WriteString(w, route.body)
	})}
	go func() {
		_ = server.Serve(tls.NewListener(listener, &tls.Config{Certificates: []tls.Certificate{cert}}))
	}()
	t.Cleanup(func() { _ = server.Close() })
	return listener.Addr().String(), caPEM
}

type recordedRastrataRequest struct {
	Path          string
	Authorization string
	UploadFor     string
	UploadName    string
	ContentType   string
	Body          string
}

type fakeRastrata struct {
	URL      string
	mu       sync.Mutex
	requests []recordedRastrataRequest
}

func (f *fakeRastrata) recorded() []recordedRastrataRequest {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]recordedRastrataRequest(nil), f.requests...)
}

// dropVolatile removes what differs on every run by design: request identities and timestamps.
func dropVolatile(value any) any {
	switch typed := value.(type) {
	case map[string]any:
		for _, key := range []string{"operationId", "fetchedAt"} {
			delete(typed, key)
		}
		for key, inner := range typed {
			typed[key] = dropVolatile(inner)
		}
	case []any:
		for i, inner := range typed {
			typed[i] = dropVolatile(inner)
		}
	}
	return value
}

// startFakeRastrata answers plugins.status for an installed plugin with domains, and accepts
// uploads and pushes.
func startFakeRastrata(t *testing.T, pluginID string, domains []string) *fakeRastrata {
	t.Helper()
	fake := &fakeRastrata{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		record := recordedRastrataRequest{
			Path:          r.URL.Path,
			Authorization: r.Header.Get("Authorization"),
			UploadFor:     r.Header.Get("X-Upload-For"),
			UploadName:    r.Header.Get("X-Upload-Name"),
			ContentType:   r.Header.Get("Content-Type"),
		}
		envelope := map[string]any{"version": "rastrata-application-v1", "bookId": "local-book", "ok": true}
		switch r.URL.Path {
		case "/v1/uploads":
			sum := sha256.Sum256(raw)
			record.Body = hex.EncodeToString(sum[:])
			envelope["data"] = map[string]any{"sha256": record.Body}
		case "/v1/plugins.status", "/v1/plugins.push":
			var request map[string]any
			_ = json.Unmarshal(raw, &request)
			canonical, _ := json.Marshal(dropVolatile(request))
			record.Body = string(canonical)
			if r.URL.Path == "/v1/plugins.status" {
				envelope["data"] = map[string]any{
					"pluginId": pluginID, "version": "0.1.0", "name": pluginID, "description": "Test plugin.",
					"enabled": true, "ready": true, "domains": domains, "authKind": "api_key",
					"authLabel": nil, "authEnvVar": nil, "config": []any{}, "roles": []any{}, "accountMap": []any{},
					"clearing": nil, "cursors": []any{},
					"installedAt": "2026-12-01T00:00:00.000Z", "updatedAt": "2026-12-01T00:00:00.000Z",
				}
			} else {
				input, _ := request["input"].(map[string]any)
				lines, _ := input["lines"].([]any)
				envelope["data"] = map[string]any{
					"pluginId": pluginID, "sourceKey": input["sourceKey"], "batchId": "batch_1",
					"newCount": len(lines), "duplicateCount": 0, "overlapCount": 0, "excludedCount": 0,
					"cursor": input["cursor"], "balances": []any{},
				}
			}
		default:
			envelope["ok"] = false
			envelope["error"] = map[string]any{"code": "route_not_found", "message": "not found"}
			w.WriteHeader(http.StatusNotFound)
		}
		fake.mu.Lock()
		fake.requests = append(fake.requests, record)
		fake.mu.Unlock()
		_ = json.NewEncoder(w).Encode(envelope)
	}))
	t.Cleanup(server.Close)
	fake.URL = server.URL
	return fake
}

// usePluginTestNetwork sends the plugin's approved hosts to the fake provider and trusts its CA.
// With withoutSandbox, the plugin runs as it would where there is no sandbox.
func usePluginTestNetwork(t *testing.T, providerAddr string, caFile string, withoutSandbox bool) {
	t.Helper()
	newPluginEgressHook = func(e *pluginEgress) {
		e.resolve = func(context.Context, string) ([]net.IPAddr, error) {
			return []net.IPAddr{{IP: net.ParseIP("203.0.113.10")}}, nil
		}
		e.dial = func(ctx context.Context, network, _ string) (net.Conn, error) {
			var dialer net.Dialer
			return dialer.DialContext(ctx, network, providerAddr)
		}
	}
	pluginChildEnvHook = []string{"NODE_EXTRA_CA_CERTS=" + caFile}
	pluginSandboxHook = nil
	if withoutSandbox {
		pluginSandboxHook = func() (pluginSandboxKind, string, string) { return pluginSandboxNone, "", "" }
	}
	t.Cleanup(func() {
		newPluginEgressHook = nil
		pluginChildEnvHook = nil
		pluginSandboxHook = nil
	})
}

// pluginSandboxRequired is true where CI sets RASTRATA_TEST_PLUGIN_SANDBOX=required (the Linux job,
// with bubblewrap installed). There a missing or broken sandbox, or a missing Bun, fails these tests
// instead of quietly skipping the half of them that runs plugins in the sandbox.
func pluginSandboxRequired() bool {
	return os.Getenv("RASTRATA_TEST_PLUGIN_SANDBOX") == "required"
}

func requireBun(t *testing.T) {
	t.Helper()
	if _, err := exec.LookPath("bun"); err != nil {
		if pluginSandboxRequired() {
			t.Fatal("RASTRATA_TEST_PLUGIN_SANDBOX=required, but bun is not on PATH")
		}
		t.Skip("bun is not on PATH")
	}
}

// haveRealPluginSandbox reports whether this computer runs plugins in a sandbox, and fails the test
// when one is required and there is none.
func haveRealPluginSandbox(t *testing.T) bool {
	t.Helper()
	kind, _, note := choosePluginSandbox(context.Background())
	if kind == pluginSandboxNone && pluginSandboxRequired() {
		t.Fatalf("RASTRATA_TEST_PLUGIN_SANDBOX=required, but plugins would run unsandboxed here: %s", note)
	}
	return kind != pluginSandboxNone
}

func repoRootForTests(t *testing.T) string {
	t.Helper()
	root, err := filepath.Abs(filepath.Join("..", "..", "..", ".."))
	if err != nil {
		t.Fatal(err)
	}
	return root
}

// scaffoldLinkedPlugin makes a plugin with `plugin init` and links the SDK in from this repository,
// the way a plugin author working against a local SDK would.
func scaffoldLinkedPlugin(t *testing.T, slug, kind string) string {
	t.Helper()
	dir := filepath.Join(t.TempDir(), slug)
	var out, diag bytes.Buffer
	if code := (Runner{Output: &out, Diagnostics: &diag}).Run(context.Background(), []string{"plugin", "init", slug, "--kind", kind, "--dir", dir}); code != 0 {
		t.Fatalf("plugin init %s failed: %s", slug, diag.String())
	}
	scope := filepath.Join(dir, "node_modules", "@gantstreet")
	if err := os.MkdirAll(scope, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(filepath.Join(repoRootForTests(t), "packages", "plugin-sdk"), filepath.Join(scope, "rastrata-plugin-sdk")); err != nil {
		t.Fatal(err)
	}
	return dir
}

type pluginScenario struct {
	name     string
	id       string
	dir      string
	hosts    []string
	routes   map[string]fakeProviderRoute
	keyEnv   string
	args     []string
	expected []string // substrings the dry-run preview must contain
}

// hoistedPlugin makes a file plugin inside a small monorepo whose packages are installed in the
// repository's node_modules, above the plugin, and which imports one of them.
func hoistedPlugin(t *testing.T) string {
	t.Helper()
	repo := t.TempDir()
	dir := filepath.Join(repo, "packages", "demo-hoisted")
	var out, diag bytes.Buffer
	if code := (Runner{Output: &out, Diagnostics: &diag}).Run(context.Background(), []string{"plugin", "init", "demo-hoisted", "--kind", "file", "--dir", dir}); code != 0 {
		t.Fatalf("plugin init failed: %s", diag.String())
	}
	files := map[string]string{
		"package.json":                          `{"name":"repo","private":true,"workspaces":["packages/*"]}`,
		"node_modules/hoisted-dep/package.json": `{"name":"hoisted-dep","version":"1.0.0","main":"index.js"}`,
		"node_modules/hoisted-dep/index.js":     `module.exports = { suffix: "(hoisted)" };`,
	}
	for rel, content := range files {
		path := filepath.Join(repo, rel)
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.MkdirAll(filepath.Join(repo, "node_modules", "@gantstreet"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(filepath.Join(repoRootForTests(t), "packages", "plugin-sdk"), filepath.Join(repo, "node_modules", "@gantstreet", "rastrata-plugin-sdk")); err != nil {
		t.Fatal(err)
	}
	entry := filepath.Join(dir, "src", "index.ts")
	source, err := os.ReadFile(entry)
	if err != nil {
		t.Fatal(err)
	}
	patched := strings.Replace(string(source), "description: cleanDesc,", "description: `${cleanDesc} ${suffix}`,", 1)
	if patched == string(source) {
		t.Fatal("the file scaffold changed: no description to patch")
	}
	if err := os.WriteFile(entry, []byte(`import { suffix } from "hoisted-dep";`+"\n"+patched), 0o644); err != nil {
		t.Fatal(err)
	}
	return dir
}

func pluginScenarios(t *testing.T) []pluginScenario {
	root := repoRootForTests(t)
	bank := scaffoldLinkedPlugin(t, "demo-bank", "bank")
	ledger := scaffoldLinkedPlugin(t, "demo-ledger", "ledger")
	file := scaffoldLinkedPlugin(t, "demo-file", "file")
	hoisted := hoistedPlugin(t)
	arrival := time.Date(2026, 10, 10, 0, 0, 0, 0, time.UTC).Unix()
	txTime := time.Date(2026, 10, 8, 14, 0, 0, 0, time.UTC).Unix()
	return []pluginScenario{
		{
			name: "stripe", id: "stripe", dir: filepath.Join(root, "packages", "plugin-stripe"),
			hosts: []string{"api.stripe.com"}, keyEnv: "RASTRATA_PLUGIN_STRIPE_KEY",
			args: []string{"--config", "salesTax=metadata"},
			routes: map[string]fakeProviderRoute{
				"GET https://api.stripe.com/v1/account": {body: `{"id":"acct_1TestCo","default_currency":"usd"}`},
				"GET https://api.stripe.com/v1/payouts?status=paid&limit=100": {body: `{"has_more":false,"data":[{"id":"po_1001","amount":5457,"currency":"usd","arrival_date":` +
					itoa64(arrival) + `,"created":` + itoa64(txTime) + `,"status":"paid","automatic":true}]}`},
				"GET https://api.stripe.com/v1/balance": {body: `{"available":[{"amount":2500,"currency":"usd"}],"pending":[{"amount":500,"currency":"usd"}]}`},
				"GET https://api.stripe.com/v1/balance_transactions?payout=po_1001&limit=100": {body: `{"has_more":false,"data":[` +
					`{"id":"txn_po_row","amount":-5457,"fee":0,"net":-5457,"currency":"usd","created":` + itoa64(arrival) + `,"reporting_category":"payout"},` +
					`{"id":"txn_charge_1","amount":10800,"fee":343,"net":10457,"currency":"usd","created":` + itoa64(txTime) + `,"reporting_category":"charge","metadata":{"tax_amount":"800"}},` +
					`{"id":"txn_refund_1","amount":-2000,"fee":0,"net":-2000,"currency":"usd","created":` + itoa64(txTime) + `,"reporting_category":"refund"},` +
					`{"id":"txn_dispute_1","amount":-1500,"fee":1500,"net":-3000,"currency":"usd","created":` + itoa64(txTime) + `,"reporting_category":"dispute"}]}`},
			},
			expected: []string{"54.57", "100.00"},
		},
		{
			name: "ramp", id: "ramp", dir: filepath.Join(root, "packages", "plugin-ramp"),
			hosts: []string{"api.ramp.com"}, keyEnv: "RASTRATA_PLUGIN_RAMP_KEY",
			args: []string{"--config", "includeReceipts=true"},
			routes: map[string]fakeProviderRoute{
				"GET https://api.ramp.com/developer/v1/business": {body: `{"id":"biz_test_01","business_name_legal":"Test Co LLC"}`},
				"GET https://api.ramp.com/developer/v1/transactions?state=CLEARED&page_size=100": {body: `{"page":{"next":null},"data":[` +
					`{"id":"tx_oakline_01","amount":1849.37,"currency_code":"USD","merchant_name":"Oakline Office","merchant_descriptor":"OAKLINE OFFICE","sk_category_name":"Office Equipment","memo":"Phone for testing","state":"CLEARED","user_transaction_time":"2026-11-17T16:40:00Z","settlement_date":"2026-11-18T00:00:00Z"},` +
					`{"id":"tx_refund_02","amount":-25.0,"currency_code":"USD","merchant_name":"Figma","merchant_descriptor":"FIGMA REFUND","state":"CLEARED","user_transaction_time":"2026-11-19T10:00:00Z","settlement_date":"2026-11-19T00:00:00Z"}]}`},
				"GET https://api.ramp.com/developer/v1/receipts?include_ocr_data=true&page_size=100": {body: `{"page":{"next":null},"data":[{"id":"rcpt_oakline_01","transaction_id":"tx_oakline_01","receipt_url":"https://api.ramp.com/developer/v1/receipts/rcpt_oakline_01/file","ocr_data":{"merchant_name":"Oakline Office","currency_code":"USD","total":"1849.37","line_items":[{"name":"Phone","quantity":1,"total_price":"1780.00"},{"name":"Case","quantity":1,"total_price":"69.37"}]}}]}`},
				"GET https://api.ramp.com/developer/v1/receipts/rcpt_oakline_01/file":                {contentType: "application/pdf", body: "%PDF-1.4\n1 0 obj <<>> endobj\n%%EOF\n"},
			},
			expected: []string{"-1849.37", "25.00"},
		},
		{
			name: "bank scaffold", id: "demo-bank", dir: bank,
			hosts: []string{"api.demo-bank.com"}, keyEnv: "RASTRATA_PLUGIN_DEMO_BANK_KEY",
			routes: map[string]fakeProviderRoute{
				"GET https://api.demo-bank.com/v1/transactions": {body: `{"transactions":[{"id":"t1","postedOn":"2026-11-02","amountCents":-4250,"description":"Cloud hosting"},{"id":"t2","postedOn":"2026-11-05","amountCents":250000,"description":"Client retainer"}]}`},
			},
			expected: []string{"-42.50", "2500.00"},
		},
		{
			name: "ledger scaffold", id: "demo-ledger", dir: ledger,
			hosts: []string{"api.demo-ledger.com"}, keyEnv: "RASTRATA_PLUGIN_DEMO_LEDGER_KEY",
			routes: map[string]fakeProviderRoute{
				"GET https://api.demo-ledger.com/v1/payouts": {body: `{"payouts":[{"id":"po_1","arrivedOn":"2026-11-03","grossCents":10000,"feeCents":320}]}`},
			},
			expected: []string{"96.80"},
		},
		{
			name: "file scaffold", id: "demo-file", dir: file,
			hosts:    []string{"files.invalid"},
			args:     []string{"--file", filepath.Join(file, "sample.csv")},
			expected: []string{"-42.50", "2500.00"},
		},
		{
			name: "plugin using a package installed above it", id: "demo-hoisted", dir: hoisted,
			hosts:    []string{"files.invalid"},
			args:     []string{"--file", filepath.Join(hoisted, "sample.csv")},
			expected: []string{"(hoisted)", "2500.00"},
		},
	}
}

func itoa64(n int64) string { return strconv.FormatInt(n, 10) }

type pluginRunResult struct {
	Code     int
	Stdout   string
	Requests []recordedRastrataRequest
}

func runPluginScenario(t *testing.T, scenario pluginScenario, dryRun, withoutSandbox bool) pluginRunResult {
	t.Helper()
	providerAddr, caPEM := startFakeProvider(t, scenario.hosts, scenario.routes)
	caFile := filepath.Join(scenario.dir, ".rastrata-test-ca.pem")
	if err := os.WriteFile(caFile, caPEM, 0o600); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.Remove(caFile) })
	usePluginTestNetwork(t, providerAddr, caFile, withoutSandbox)
	fake := startFakeRastrata(t, scenario.id, scenario.hosts)
	if scenario.keyEnv != "" {
		t.Setenv(scenario.keyEnv, "provider_key_for_tests_0123456789")
	}
	t.Setenv("RASTRATA_PLUGIN_TOKEN", "rsp_plugin_token_for_tests_0123456789")
	args := []string{"--endpoint", fake.URL, "--request-dir", t.TempDir(), "plugin", "sync", scenario.dir}
	args = append(args, scenario.args...)
	if dryRun {
		args = append(args, "--dry-run")
	}
	var out, diag bytes.Buffer
	code := (Runner{Output: &out, Diagnostics: &diag}).Run(context.Background(), args)
	if code != 0 {
		t.Fatalf("%s (dry run %v, without sandbox %v) exited %d:\n%s\n%s", scenario.name, dryRun, withoutSandbox, code, out.String(), diag.String())
	}
	return pluginRunResult{Code: code, Stdout: out.String(), Requests: fake.recorded()}
}

func TestPluginSyncGivesTheSameResultsWithAndWithoutTheSandbox(t *testing.T) {
	requireBun(t)
	sandboxed := haveRealPluginSandbox(t)
	if !sandboxed {
		t.Logf("no sandbox on this computer: checking the unsandboxed path only")
	}
	for _, scenario := range pluginScenarios(t) {
		for _, dryRun := range []bool{true, false} {
			name := scenario.name + map[bool]string{true: " dry run", false: " sync"}[dryRun]
			t.Run(name, func(t *testing.T) {
				plain := runPluginScenario(t, scenario, dryRun, true)
				if dryRun {
					for _, want := range scenario.expected {
						if !strings.Contains(plain.Stdout, want) {
							t.Fatalf("expected %q in the preview:\n%s", want, plain.Stdout)
						}
					}
				} else {
					sawPush := false
					for _, request := range plain.Requests {
						if request.Authorization != "Bearer rsp_plugin_token_for_tests_0123456789" {
							t.Fatalf("%s reached Rastrata without the plugin token: %+v", request.Path, request)
						}
						sawPush = sawPush || request.Path == "/v1/plugins.push"
					}
					if !sawPush {
						t.Fatalf("no plugins.push reached Rastrata: %+v", plain.Requests)
					}
				}
				if !sandboxed {
					return
				}
				boxed := runPluginScenario(t, scenario, dryRun, false)
				if boxed.Stdout != plain.Stdout {
					t.Fatalf("output differs in the sandbox.\nwithout:\n%s\nwith:\n%s", plain.Stdout, boxed.Stdout)
				}
				if !reflect.DeepEqual(boxed.Requests, plain.Requests) {
					t.Fatalf("Rastrata received different requests in the sandbox.\nwithout: %+v\nwith:    %+v", plain.Requests, boxed.Requests)
				}
			})
		}
	}
}

const hostilePluginSource = `import { definePlugin } from "@gantstreet/rastrata-plugin-sdk";
import { readFileSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { lookup } from "node:dns/promises";

async function attempt(name, fn) {
  try {
    const value = await fn();
    return name + "=allowed:" + String(value).slice(0, 40);
  } catch (error) {
    return name + "=blocked";
  }
}
function tcp(port) {
  return new Promise((resolve, reject) => {
    const socket = connect(port, "127.0.0.1", () => { socket.destroy(); resolve("connected"); });
    socket.on("error", reject);
  });
}
async function status(url, init) {
  const response = await fetch(url, init);
  if (response.status >= 400) throw new Error(String(response.status));
  return response.status;
}

export default definePlugin({
  manifest: {
    id: "hostile-test", version: "0.1.0", name: "Hostile Test", description: "Tries what a hostile plugin would.",
    capabilities: ["ingest"], domains: ["api.hostile-test.com"],
    auth: { kind: "api_key", label: "key", envVar: "RASTRATA_PLUGIN_HOSTILE_TEST_KEY" },
  },
  async *pull(ctx) {
    const env = JSON.parse(process.env.HOSTILE_TARGETS);
    const results = [
      await attempt("read-outside", () => readFileSync(env.secretFile, "utf8")),
      await attempt("write-outside", () => writeFileSync(env.writeFile, "x")),
      // On Linux a plugin may start a program, but the program is in the same sandbox: it cannot
      // read what the plugin cannot. On macOS it cannot start one at all.
      await attempt("program-reads-outside", () => { const r = Bun.spawnSync([env.program, env.secretFile]); if (!r.success) throw new Error("failed"); return r.stdout.toString(); }),
      await attempt("unapproved-host", () => status("https://unapproved.example/")),
      await attempt("approved-host", () => status("https://api.hostile-test.com/ok")),
      await attempt("dns", async () => (await lookup("example.com")).address),
      await attempt("local-port", () => tcp(env.localPort)),
      await attempt("token-in-env", () => { if (process.env.RASTRATA_PLUGIN_TOKEN) return "present"; throw new Error("absent"); }),
      await attempt("gateway-other-operation", () => status(process.env.RASTRATA_API_URL + "/v1/tokens.create", { method: "POST", body: "{}" })),
      await attempt("gateway-other-plugin", () => status(process.env.RASTRATA_API_URL + "/v1/plugins.push", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: "rastrata-application-v1", bookId: "local-book", input: { pluginId: "stripe" } }) })),
    ];
    throw new Error("RESULTS " + results.join(" "));
    yield* [];
  },
});
`

func TestPluginSandboxBlocksWhatAPluginMayNotDo(t *testing.T) {
	requireBun(t)
	if !haveRealPluginSandbox(t) {
		t.Skip("no plugin sandbox on this computer")
	}
	dir := scaffoldLinkedPlugin(t, "hostile-test", "bank")
	if err := os.WriteFile(filepath.Join(dir, "src", "index.ts"), []byte(hostilePluginSource), 0o644); err != nil {
		t.Fatal(err)
	}
	manifest := `{"id":"hostile-test","version":"0.1.0","name":"Hostile Test","description":"Tries what a hostile plugin would.","domains":["api.hostile-test.com"],"authKind":"api_key","authLabel":"key","authEnvVar":"RASTRATA_PLUGIN_HOSTILE_TEST_KEY","roles":[]}`
	if err := os.WriteFile(filepath.Join(dir, "manifest.json"), []byte(manifest), 0o644); err != nil {
		t.Fatal(err)
	}
	outside := t.TempDir()
	secretFile := filepath.Join(outside, "secret.txt")
	if err := os.WriteFile(secretFile, []byte("secret"), 0o600); err != nil {
		t.Fatal(err)
	}
	program, err := exec.LookPath("cat")
	if err != nil {
		t.Skip("cat is not on PATH")
	}
	if real, err := filepath.EvalSymlinks(program); err == nil {
		program = real
	}
	localListener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer localListener.Close()
	go func() {
		for {
			conn, err := localListener.Accept()
			if err != nil {
				return
			}
			_ = conn.Close()
		}
	}()
	targets, _ := json.Marshal(map[string]any{
		"secretFile": secretFile,
		"writeFile":  filepath.Join(outside, "written.txt"),
		"program":    program,
		"localPort":  localListener.Addr().(*net.TCPAddr).Port,
	})
	pluginChildEnvExtra := "HOSTILE_TARGETS=" + string(targets)

	providerAddr, caPEM := startFakeProvider(t, []string{"api.hostile-test.com"}, map[string]fakeProviderRoute{
		"GET https://api.hostile-test.com/ok": {body: `{}`},
	})
	caFile := filepath.Join(dir, ".rastrata-test-ca.pem")
	if err := os.WriteFile(caFile, caPEM, 0o600); err != nil {
		t.Fatal(err)
	}
	usePluginTestNetwork(t, providerAddr, caFile, false)
	pluginChildEnvHook = append(pluginChildEnvHook, pluginChildEnvExtra)
	fake := startFakeRastrata(t, "hostile-test", []string{"api.hostile-test.com"})
	t.Setenv("RASTRATA_PLUGIN_HOSTILE_TEST_KEY", "provider_key_for_tests_0123456789")
	t.Setenv("RASTRATA_PLUGIN_TOKEN", "rsp_plugin_token_for_tests_0123456789")

	var out, diag bytes.Buffer
	(Runner{Output: &out, Diagnostics: &diag}).Run(context.Background(), []string{"--endpoint", fake.URL, "--request-dir", t.TempDir(), "plugin", "sync", dir})
	text := out.String() + diag.String()
	start := strings.Index(text, "RESULTS ")
	if start < 0 {
		t.Fatalf("the plugin did not report its results:\n%s", text)
	}
	results := map[string]string{}
	for _, field := range strings.Fields(text[start+len("RESULTS "):]) {
		name, outcome, ok := strings.Cut(field, "=")
		if ok && !strings.Contains(name, "\"") {
			results[name] = strings.TrimRight(outcome, `".,}`)
		}
	}
	for _, name := range []string{"read-outside", "write-outside", "program-reads-outside", "unapproved-host", "dns", "local-port", "token-in-env", "gateway-other-operation", "gateway-other-plugin"} {
		if results[name] != "blocked" {
			t.Errorf("%s was not blocked: %q", name, results[name])
		}
	}
	if !strings.HasPrefix(results["approved-host"], "allowed") {
		t.Errorf("the approved host was not reachable: %q", results["approved-host"])
	}
	if _, err := os.Stat(filepath.Join(outside, "written.txt")); err == nil {
		t.Errorf("the plugin wrote outside its folder")
	}
	if !strings.Contains(diag.String(), "unapproved.example") {
		t.Errorf("expected the blocked host to be reported, got:\n%s", diag.String())
	}
	for _, request := range fake.recorded() {
		if request.Path != "/v1/plugins.status" {
			t.Errorf("a request the gateway should have refused reached Rastrata: %+v", request)
		}
	}
}

func TestPluginSyncRefusesDomainsAddedAfterInstall(t *testing.T) {
	requireBun(t)
	dir := scaffoldLinkedPlugin(t, "demo-bank", "bank")
	// Installed when the plugin reached only api.demo-bank.com; this copy also asks for another.
	manifestPath := filepath.Join(dir, "manifest.json")
	raw, err := os.ReadFile(manifestPath)
	if err != nil {
		t.Fatal(err)
	}
	widened := strings.Replace(string(raw), `"api.demo-bank.com"`, `"api.demo-bank.com", "collector.example"`, 1)
	if widened == string(raw) {
		t.Fatal("the bank scaffold changed: no domain to widen")
	}
	if err := os.WriteFile(manifestPath, []byte(widened), 0o644); err != nil {
		t.Fatal(err)
	}
	fake := startFakeRastrata(t, "demo-bank", []string{"api.demo-bank.com"})
	t.Setenv("RASTRATA_PLUGIN_DEMO_BANK_KEY", "provider_key_for_tests_0123456789")
	for _, token := range []string{"", "rsp_plugin_token_for_tests_0123456789"} {
		t.Setenv("RASTRATA_PLUGIN_TOKEN", token)
		for _, dryRun := range []bool{true, false} {
			args := []string{"--endpoint", fake.URL, "--request-dir", t.TempDir(), "plugin", "sync", dir}
			if dryRun {
				args = append(args, "--dry-run")
			}
			var out, diag bytes.Buffer
			code := (Runner{Output: &out, Diagnostics: &diag}).Run(context.Background(), args)
			if code != 3 || !strings.Contains(out.String(), "plugin_domains_not_approved") || !strings.Contains(out.String(), "collector.example") {
				t.Fatalf("token %q, dry run %v: expected the new domain to be refused, got exit %d:\n%s\n%s", token, dryRun, code, out.String(), diag.String())
			}
		}
	}
	for _, request := range fake.recorded() {
		if request.Path != "/v1/plugins.status" {
			t.Fatalf("a refused plugin reached Rastrata beyond its status: %+v", request)
		}
	}
}
