package cli

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/Gant-Street/rastrata/apps/terminal/internal/api"
)

const loginTestKey = "rsa_abcdef0123456789_DDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDD"

type loginServerState struct {
	mu             sync.Mutex
	tokenRequests  []api.CLITokenInput
	bookCalls      int
	tokenUserAgent string
}

func startLoginServer(t *testing.T) (*loginServerState, string) {
	t.Helper()
	state := &loginServerState{}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/auth/cli/token":
			var body api.CLITokenInput
			if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
				w.WriteHeader(http.StatusBadRequest)
				return
			}
			state.mu.Lock()
			state.tokenRequests = append(state.tokenRequests, body)
			state.tokenUserAgent = r.Header.Get("User-Agent")
			state.mu.Unlock()
			w.WriteHeader(http.StatusCreated)
			_, _ = w.Write([]byte(`{"secret":"` + loginTestKey + `","key":{"id":"abcdef0123456789","name":"` + body.Name + `","scopes":["read","draft","post"],"expiresAt":"2027-06-01T00:00:00.000Z"},"workspace":{"id":"wsp_login_01","name":"Front Range Coffee LLC","slug":"front-range-coffee"}}`))
		case "/auth/agent-token":
			_, _ = w.Write([]byte(`{"token":"jwt-login-1","expiresIn":300,"workspace":"wsp_login_01"}`))
		case "/v1/book.get":
			state.mu.Lock()
			state.bookCalls++
			state.mu.Unlock()
			_ = json.NewEncoder(w).Encode(map[string]any{
				"version": api.Version, "bookId": "local-book", "ok": true,
				"data": map[string]any{
					"enabled": true, "bookId": "local-book", "setup": nil, "mode": "hosted",
					"permissions": []string{"read", "draft", "post"}, "head": nil,
					"principal":   map[string]any{"kind": "token", "tokenId": "abcdef0123456789", "label": "Agent on studio-mac", "expiresAt": "2027-06-01T00:00:00.000Z"},
					"ownerAccess": "key",
				},
			})
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	t.Cleanup(srv.Close)
	return state, srv.URL
}

func TestLoginFullLoopbackPKCEFlowAliasAndJSON(t *testing.T) {
	config, project := connectSetting(t)
	state, endpoint := startLoginServer(t)

	prevOpen := openBrowser
	t.Cleanup(func() { openBrowser = prevOpen })

	var openedURL string
	var callbackBody string
	var callbackStatus int
	doneCallback := make(chan error, 1)

	openBrowser = func(raw string) error {
		openedURL = raw
		go func() {
			parsed, err := url.Parse(raw)
			if err != nil {
				doneCallback <- err
				return
			}
			q := parsed.Query()
			redirectURI := q.Get("redirect_uri")
			cbURL := redirectURI + "?code=oauth_code_123&state=" + url.QueryEscape(q.Get("state"))
			resp, err := http.Get(cbURL)
			if err != nil {
				doneCallback <- err
				return
			}
			defer resp.Body.Close()
			body, _ := io.ReadAll(resp.Body)
			callbackStatus = resp.StatusCode
			callbackBody = string(body)
			doneCallback <- nil
		}()
		return nil
	}

	var out, diag strings.Builder
	reqDir := filepath.Join(t.TempDir(), "requests")
	runner := Runner{Input: strings.NewReader(""), Output: &out, Diagnostics: &diag}
	exit := runner.Run(context.Background(), []string{
		"login",
		"--endpoint", endpoint,
		"--request-dir", reqDir,
		"--alias", "coffee",
		"--agent", "all",
		"--json",
	})
	if err := <-doneCallback; err != nil {
		t.Fatalf("callback request failed: %v", err)
	}
	if exit != 0 {
		t.Fatalf("login failed (exit %d):\nout=%s\ndiag=%s", exit, out.String(), diag.String())
	}

	// Verify authorize URL structure and PKCE S256 match.
	parsedAuth, err := url.Parse(openedURL)
	if err != nil {
		t.Fatalf("invalid authorize URL %q: %v", openedURL, err)
	}
	if parsedAuth.Path != "/auth/oauth/authorize" {
		t.Fatalf("authorize path = %q", parsedAuth.Path)
	}
	authQuery := parsedAuth.Query()
	if authQuery.Get("response_type") != "code" ||
		authQuery.Get("client_id") != endpoint+"/auth/oauth/cli-client" ||
		authQuery.Get("code_challenge_method") != "S256" ||
		authQuery.Get("resource") != endpoint+"/v1" ||
		!strings.HasPrefix(authQuery.Get("redirect_uri"), "http://127.0.0.1:") ||
		!strings.HasSuffix(authQuery.Get("redirect_uri"), "/callback") {
		t.Fatalf("unexpected authorize query: %v", authQuery)
	}

	// Browser received a clean minimal HTML success page.
	if callbackStatus != http.StatusOK || !strings.Contains(callbackBody, "Connected to Rastrata. You can close this tab.") {
		t.Fatalf("unexpected callback page (%d): %s", callbackStatus, callbackBody)
	}

	// Verify POST /auth/cli/token received matching PKCE verifier, redirect_uri, client_id, and default name.
	state.mu.Lock()
	reqs := append([]api.CLITokenInput(nil), state.tokenRequests...)
	ua := state.tokenUserAgent
	bookCalls := state.bookCalls
	state.mu.Unlock()
	if len(reqs) != 1 {
		t.Fatalf("expected 1 /auth/cli/token call, got %d", len(reqs))
	}
	tokReq := reqs[0]
	sum := sha256.Sum256([]byte(tokReq.CodeVerifier))
	wantChallenge := base64.RawURLEncoding.EncodeToString(sum[:])
	if tokReq.Code != "oauth_code_123" ||
		wantChallenge != authQuery.Get("code_challenge") ||
		tokReq.RedirectURI != authQuery.Get("redirect_uri") ||
		tokReq.ClientID != endpoint+"/auth/oauth/cli-client" ||
		tokReq.Name != "Agent on studio-mac" {
		t.Fatalf("unexpected token exchange input: %+v", tokReq)
	}
	if !strings.HasPrefix(ua, "rastrata-cli/") {
		t.Fatalf("expected rastrata-cli/ User-Agent, got %q", ua)
	}
	if bookCalls != 1 {
		t.Fatalf("expected 1 verification book.get call, got %d", bookCalls)
	}

	// Quiet browser launch: prints "Opening browser to sign in..." without dumping the raw PKCE URL;
	// secret is NEVER printed anywhere.
	if !strings.Contains(diag.String(), "Opening browser to sign in...") {
		t.Fatalf("expected quiet browser launch status on stderr:\n%s", diag.String())
	}
	if strings.Contains(diag.String(), openedURL) {
		t.Fatalf("did not expect raw authorize URL on stderr when browser opens cleanly:\n%s", diag.String())
	}
	if strings.Contains(out.String()+diag.String(), "rsa_") || strings.Contains(out.String()+diag.String(), loginTestKey[20:]) {
		t.Fatalf("secret leaked in CLI output")
	}
	if strings.Contains(out.String(), "\x1b") {
		t.Fatalf("ANSI escape leaked into --json output: %q", out.String())
	}

	// Verify JSON envelope output.
	var env struct {
		OK   bool `json:"ok"`
		Data struct {
			Connected bool   `json:"connected"`
			Checked   bool   `json:"checked"`
			Alias     string `json:"alias"`
			Workspace struct {
				ID   string `json:"id"`
				Name string `json:"name"`
				Slug string `json:"slug"`
			} `json:"workspace"`
		} `json:"data"`
	}
	if err := json.Unmarshal([]byte(out.String()), &env); err != nil || !env.OK {
		t.Fatalf("invalid JSON envelope: %v\n%s", err, out.String())
	}
	if !env.Data.Connected || !env.Data.Checked || env.Data.Alias != "coffee" || env.Data.Workspace.ID != "wsp_login_01" || env.Data.Workspace.Name != "Front Range Coffee LLC" {
		t.Fatalf("unexpected login result: %+v", env.Data)
	}

	// Verify connections.json persisted the alias and agentkit files were written.
	kept, err := api.LoadConnections(os.Getenv)
	if err != nil || len(kept) != 1 || kept[0].Alias != "coffee" || kept[0].Key != loginTestKey {
		t.Fatalf("unexpected saved connections in %s: %+v (%v)", config, kept, err)
	}
	for _, rel := range []string{".claude/skills/rastrata/SKILL.md", ".claude/skills/rastrata/guide.md", "AGENTS.md"} {
		if _, err := os.Stat(filepath.Join(project, filepath.FromSlash(rel))); err != nil {
			t.Errorf("expected agentkit file %s: %v", rel, err)
		}
	}
	// Verify finalizeConnection cached the exchanged JWT in the token cache dir.
	tokenCacheEntries, err := os.ReadDir(filepath.Join(filepath.Dir(reqDir), "tokens"))
	if err != nil || len(tokenCacheEntries) == 0 {
		t.Fatalf("expected cached JWT token file in %s, got entries=%v err=%v", filepath.Join(filepath.Dir(reqDir), "tokens"), tokenCacheEntries, err)
	}
}

func TestLoginBareWritesZeroFilesAndLogoutClearsCachedToken(t *testing.T) {
	_, project := connectSetting(t)
	_, endpoint := startLoginServer(t)

	prevOpen := openBrowser
	t.Cleanup(func() { openBrowser = prevOpen })

	done := make(chan struct{})
	openBrowser = func(raw string) error {
		go func() {
			defer close(done)
			parsed, _ := url.Parse(raw)
			q := parsed.Query()
			resp, err := http.Get(q.Get("redirect_uri") + "?code=oauth_bare&state=" + url.QueryEscape(q.Get("state")))
			if err == nil {
				resp.Body.Close()
			}
		}()
		return nil
	}

	reqDir := filepath.Join(t.TempDir(), "requests")
	var out, diag strings.Builder
	runner := Runner{Input: strings.NewReader(""), Output: &out, Diagnostics: &diag}
	exit := runner.Run(context.Background(), []string{
		"login", "--endpoint", endpoint, "--request-dir", reqDir, "--format", "text",
	})
	<-done
	if exit != 0 {
		t.Fatalf("bare login failed (exit %d): out=%s diag=%s", exit, out.String(), diag.String())
	}
	entries, err := os.ReadDir(project)
	if err != nil || len(entries) != 0 {
		t.Fatalf("bare `rastrata login` without --agent must write ZERO files in CWD, found: %v (err=%v)", entries, err)
	}
	tokenCacheDir := filepath.Join(filepath.Dir(reqDir), "tokens")
	beforeLogout, _ := os.ReadDir(tokenCacheDir)
	if len(beforeLogout) == 0 {
		t.Fatalf("expected cached JWT before logout in %s", tokenCacheDir)
	}

	out.Reset()
	diag.Reset()
	exit = runner.Run(context.Background(), []string{"logout", "--request-dir", reqDir, "--format", "text"})
	if exit != 0 || !strings.Contains(out.String(), "Disconnected") {
		t.Fatalf("logout failed (exit %d): out=%q diag=%q", exit, out.String(), diag.String())
	}
	afterLogout, _ := os.ReadDir(tokenCacheDir)
	if len(afterLogout) != 0 {
		t.Fatalf("logout must clear cached JWT files from disk, remaining: %v", afterLogout)
	}
}

func TestLoginRejectsStateMismatchWithoutCallingTokenEndpoint(t *testing.T) {
	_, _ = connectSetting(t)
	state, endpoint := startLoginServer(t)

	prevOpen := openBrowser
	t.Cleanup(func() { openBrowser = prevOpen })

	var status int
	done := make(chan struct{})
	openBrowser = func(raw string) error {
		go func() {
			defer close(done)
			parsed, _ := url.Parse(raw)
			redirectURI := parsed.Query().Get("redirect_uri")
			resp, err := http.Get(redirectURI + "?code=oauth_code_123&state=forged-state")
			if err == nil {
				status = resp.StatusCode
				resp.Body.Close()
			}
		}()
		return nil
	}

	var out, diag strings.Builder
	runner := Runner{Input: strings.NewReader(""), Output: &out, Diagnostics: &diag}
	exit := runner.Run(context.Background(), []string{
		"login", "--endpoint", endpoint, "--request-dir", t.TempDir(), "--agent", "none", "--json",
	})
	<-done

	if status != http.StatusBadRequest {
		t.Fatalf("expected HTTP 400 on state mismatch, got %d", status)
	}
	if exit != 3 || !strings.Contains(out.String(), `"code":"login_state_mismatch"`) {
		t.Fatalf("expected login_state_mismatch exit 3, got exit=%d out=%s diag=%s", exit, out.String(), diag.String())
	}
	state.mu.Lock()
	calls := len(state.tokenRequests)
	state.mu.Unlock()
	if calls != 0 {
		t.Fatalf("token endpoint must not be called on state mismatch (called %d times)", calls)
	}
}

func TestLoginHandlesBrowserAccessDeniedCleanly(t *testing.T) {
	_, _ = connectSetting(t)
	state, endpoint := startLoginServer(t)

	prevOpen := openBrowser
	t.Cleanup(func() { openBrowser = prevOpen })

	done := make(chan struct{})
	openBrowser = func(raw string) error {
		go func() {
			defer close(done)
			parsed, _ := url.Parse(raw)
			q := parsed.Query()
			redirectURI := q.Get("redirect_uri")
			resp, err := http.Get(redirectURI + "?error=access_denied&error_description=User+cancelled&state=" + url.QueryEscape(q.Get("state")))
			if err == nil {
				resp.Body.Close()
			}
		}()
		return nil
	}

	var out, diag strings.Builder
	runner := Runner{Input: strings.NewReader(""), Output: &out, Diagnostics: &diag}
	exit := runner.Run(context.Background(), []string{
		"login", "--endpoint", endpoint, "--request-dir", t.TempDir(), "--agent", "none", "--json",
	})
	<-done

	if exit != 3 || !strings.Contains(out.String(), `"code":"login_denied"`) || !strings.Contains(out.String(), "User cancelled") {
		t.Fatalf("expected login_denied exit 3, got exit=%d out=%s diag=%s", exit, out.String(), diag.String())
	}
	state.mu.Lock()
	calls := len(state.tokenRequests)
	state.mu.Unlock()
	if calls != 0 {
		t.Fatalf("token endpoint must not be called on access_denied")
	}
}

func TestLoginNoBrowserAndTimeoutShutdownCleanly(t *testing.T) {
	_, _ = connectSetting(t)
	_, endpoint := startLoginServer(t)

	prevOpen, prevTimeout := openBrowser, loginTimeout
	t.Cleanup(func() {
		openBrowser = prevOpen
		loginTimeout = prevTimeout
	})

	browserCalled := false
	openBrowser = func(string) error {
		browserCalled = true
		return nil
	}
	loginTimeout = 80 * time.Millisecond

	var out, diag strings.Builder
	runner := Runner{Input: strings.NewReader(""), Output: &out, Diagnostics: &diag}
	exit := runner.Run(context.Background(), []string{
		"login", "--endpoint", endpoint, "--request-dir", t.TempDir(), "--no-browser", "--agent", "none", "--json",
	})
	if browserCalled {
		t.Fatal("--no-browser must not invoke openBrowser")
	}
	if exit != 3 || !strings.Contains(out.String(), `"code":"login_timed_out"`) {
		t.Fatalf("expected login_timed_out, got exit=%d out=%s diag=%s", exit, out.String(), diag.String())
	}
	if !strings.Contains(diag.String(), endpoint+"/auth/oauth/authorize?") {
		t.Fatalf("expected authorize URL on stderr even with --no-browser:\n%s", diag.String())
	}
}

func TestLoginFallsBackToPrintingURLWhenBrowserFailsAndSkipsHomeFolderFiles(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)
	t.Setenv("RASTRATA_CONFIG_DIR", filepath.Join(t.TempDir(), "config"))
	t.Setenv("RASTRATA_TOKEN", "")
	t.Setenv("RASTRATA_OWNER_KEY_FILE", "")
	previousWD, _ := os.Getwd()
	if err := os.Chdir(home); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.Chdir(previousWD) })

	_, endpoint := startLoginServer(t)
	prevOpen := openBrowser
	t.Cleanup(func() { openBrowser = prevOpen })

	done := make(chan struct{})
	openBrowser = func(raw string) error {
		go func() {
			defer close(done)
			parsed, _ := url.Parse(raw)
			q := parsed.Query()
			resp, err := http.Get(q.Get("redirect_uri") + "?code=oauth_home&state=" + url.QueryEscape(q.Get("state")))
			if err == nil {
				resp.Body.Close()
			}
		}()
		return io.ErrUnexpectedEOF
	}

	var out, diag strings.Builder
	runner := Runner{Input: strings.NewReader(""), Output: &out, Diagnostics: &diag}
	exit := runner.Run(context.Background(), []string{
		"login", "--endpoint", endpoint, "--request-dir", t.TempDir(), "--format", "text",
	})
	<-done

	if exit != 0 {
		t.Fatalf("expected exit 0, got %d out=%q diag=%q", exit, out.String(), diag.String())
	}
	if !strings.Contains(diag.String(), endpoint+"/auth/oauth/authorize?") {
		t.Fatalf("expected fallback authorize URL when openBrowser fails:\n%s", diag.String())
	}
	if !strings.Contains(out.String(), "Connected to Front Range Coffee LLC.") || !strings.Contains(out.String(), "Access: ") {
		t.Fatalf("expected clean human summary on stdout:\n%s", out.String())
	}
	if strings.Contains(out.String(), `"version"`) {
		t.Fatalf("did not expect raw JSON in text mode:\n%s", out.String())
	}
	if _, err := os.Stat(filepath.Join(home, "AGENTS.md")); !os.IsNotExist(err) {
		t.Fatalf("rastrata login from $HOME must not drop AGENTS.md into the home folder")
	}
}
