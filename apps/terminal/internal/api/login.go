package api

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"io"
	"net"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"sync"
	"time"
)

// PKCEChallenge holds a freshly generated OAuth 2.1 PKCE verifier, its S256 challenge, and random state.
type PKCEChallenge struct {
	Verifier  string
	Challenge string
	State     string
}

// NewPKCEChallenge creates a 32-byte random base64url PKCE verifier, its S256 challenge, and a random state.
func NewPKCEChallenge() (PKCEChallenge, error) {
	var verifierBytes [32]byte
	if _, err := rand.Read(verifierBytes[:]); err != nil {
		return PKCEChallenge{}, err
	}
	var stateBytes [32]byte
	if _, err := rand.Read(stateBytes[:]); err != nil {
		return PKCEChallenge{}, err
	}
	verifier := base64.RawURLEncoding.EncodeToString(verifierBytes[:])
	sum := sha256.Sum256([]byte(verifier))
	challenge := base64.RawURLEncoding.EncodeToString(sum[:])
	state := base64.RawURLEncoding.EncodeToString(stateBytes[:])
	return PKCEChallenge{
		Verifier:  verifier,
		Challenge: challenge,
		State:     state,
	}, nil
}

// CLIClientID returns the first-party OAuth client_id for the given Rastrata origin.
func CLIClientID(origin string) string {
	return strings.TrimRight(origin, "/") + "/auth/oauth/cli-client"
}

// CLIAuthorizeURL builds the browser OAuth 2.1 + PKCE authorize URL for loopback login.
func CLIAuthorizeURL(origin, redirectURI string, pkce PKCEChallenge) string {
	base := strings.TrimRight(origin, "/")
	query := url.Values{}
	query.Set("response_type", "code")
	query.Set("client_id", CLIClientID(base))
	query.Set("redirect_uri", redirectURI)
	query.Set("code_challenge", pkce.Challenge)
	query.Set("code_challenge_method", "S256")
	query.Set("state", pkce.State)
	query.Set("resource", base+"/v1")
	return base + "/auth/oauth/authorize?" + query.Encode()
}

// CLITokenInput is sent to POST /auth/cli/token after the loopback callback receives an authorization code.
type CLITokenInput struct {
	Code         string `json:"code"`
	CodeVerifier string `json:"code_verifier"`
	RedirectURI  string `json:"redirect_uri"`
	ClientID     string `json:"client_id"`
	Name         string `json:"name,omitempty"`
}

// LoopbackCallback is an ephemeral 127.0.0.1 HTTP server that waits for a single OAuth redirect on /callback.
type LoopbackCallback struct {
	RedirectURI string
	bookID      string
	listener    net.Listener
	server      *http.Server
	result      chan callbackOutcome
	once        sync.Once
}

type callbackOutcome struct {
	code string
	err  *Error
}

// StartLoopbackCallback binds an ephemeral loopback port and begins serving /callback.
func StartLoopbackCallback(expectedState, bookID string) (*LoopbackCallback, error) {
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return nil, fmt.Errorf("cannot open a local callback listener on 127.0.0.1: %w", err)
	}
	port := listener.Addr().(*net.TCPAddr).Port
	cb := &LoopbackCallback{
		RedirectURI: fmt.Sprintf("http://127.0.0.1:%d/callback", port),
		bookID:      bookID,
		listener:    listener,
		result:      make(chan callbackOutcome, 1),
	}
	mux := http.NewServeMux()
	mux.HandleFunc("/callback", func(w http.ResponseWriter, r *http.Request) {
		cb.handle(w, r, expectedState, bookID)
	})
	cb.server = &http.Server{
		Handler:           mux,
		ReadHeaderTimeout: 10 * time.Second,
	}
	go func() {
		_ = cb.server.Serve(listener)
	}()
	return cb, nil
}

func (cb *LoopbackCallback) finish(outcome callbackOutcome) {
	cb.once.Do(func() {
		cb.result <- outcome
	})
}

func (cb *LoopbackCallback) handle(w http.ResponseWriter, r *http.Request, expectedState, bookID string) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Content-Type", "text/html; charset=utf-8")

	if r.Method != http.MethodGet {
		w.WriteHeader(http.StatusMethodNotAllowed)
		_, _ = io.WriteString(w, renderCallbackHTML("Method not allowed", "Return to your terminal and try again.", true))
		return
	}
	q := r.URL.Query()
	gotState := q.Get("state")
	if gotState == "" || subtle.ConstantTimeCompare([]byte(gotState), []byte(expectedState)) != 1 {
		w.WriteHeader(http.StatusBadRequest)
		_, _ = io.WriteString(w, renderCallbackHTML("Sign-in failed", "The sign-in state did not match. Return to your terminal and run rastrata login again.", true))
		cb.finish(callbackOutcome{err: callbackFailure(bookID, "login_state_mismatch", "Sign-in callback state did not match; nothing was connected. Run rastrata login again.")})
		return
	}
	if oauthErr := strings.TrimSpace(q.Get("error")); oauthErr != "" {
		desc := sanitizeCallbackText(q.Get("error_description"), 240)
		code := "login_failed"
		heading := "Sign-in did not complete"
		body := "Return to your terminal and try again."
		msg := "Sign-in was refused by the server."
		if oauthErr == "access_denied" {
			code = "login_denied"
			heading = "Sign-in cancelled"
			body = "Access was not granted. You can close this tab."
			msg = "Sign-in was cancelled in the browser."
		}
		if desc != "" {
			msg = msg + " (" + desc + ")"
		}
		w.WriteHeader(http.StatusOK)
		_, _ = io.WriteString(w, renderCallbackHTML(heading, body, true))
		cb.finish(callbackOutcome{err: callbackFailure(bookID, code, msg)})
		return
	}
	code := strings.TrimSpace(q.Get("code"))
	if code == "" {
		w.WriteHeader(http.StatusBadRequest)
		_, _ = io.WriteString(w, renderCallbackHTML("Sign-in failed", "No authorization code was returned. Return to your terminal and try again.", true))
		cb.finish(callbackOutcome{err: callbackFailure(bookID, "login_failed", "The browser redirect did not include an authorization code.")})
		return
	}
	w.WriteHeader(http.StatusOK)
	_, _ = io.WriteString(w, renderCallbackHTML("Connected to Rastrata", "Connected to Rastrata. You can close this tab.", false))
	cb.finish(callbackOutcome{code: code})
}

// Wait blocks until the browser hits /callback or ctx expires. It shuts the loopback server down cleanly.
func (cb *LoopbackCallback) Wait(ctx context.Context) (string, error) {
	defer cb.Close()
	select {
	case outcome := <-cb.result:
		if outcome.err != nil {
			return "", outcome.err
		}
		return outcome.code, nil
	case <-ctx.Done():
		if errors.Is(ctx.Err(), context.DeadlineExceeded) {
			return "", callbackFailure(cb.bookID, "login_timed_out", "Timed out waiting for browser sign-in. Run rastrata login again.")
		}
		return "", callbackFailure(cb.bookID, "login_cancelled", "Sign-in was cancelled.")
	}
}

// Close shuts down the loopback server.
func (cb *LoopbackCallback) Close() {
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	_ = cb.server.Shutdown(shutdownCtx)
	_ = cb.listener.Close()
}

func callbackFailure(bookID, code, message string) *Error {
	return &Error{
		Response: Response{
			Version: Version,
			BookID:  bookID,
			Error: &Failure{
				Code:      code,
				Message:   message,
				Details:   []FieldError{},
				Retryable: false,
			},
		},
	}
}

func sanitizeCallbackText(text string, limit int) string {
	var b strings.Builder
	for _, r := range strings.TrimSpace(text) {
		if r < 0x20 || r == 0x7f {
			b.WriteByte(' ')
			continue
		}
		b.WriteRune(r)
		if b.Len() >= limit {
			break
		}
	}
	return strings.TrimSpace(b.String())
}

func renderCallbackHTML(title, message string, isError bool) string {
	ruleColor := "#000000"
	if isError {
		ruleColor = "#c50000"
	}
	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Rastrata</title>
<style>
  body{margin:0;background:#f2f2f2;color:#000;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Inter,sans-serif;display:grid;place-items:center;min-height:100vh}
  main{background:#fff;border-top:2px solid ` + ruleColor + `;border-right:1px solid #e3e3e3;border-bottom:1px solid #e3e3e3;border-left:1px solid #e3e3e3;max-width:440px;width:calc(100% - 32px);padding:28px 28px 24px}
  h1{margin:0 0 8px;font-size:18px;font-weight:700;letter-spacing:-0.02em}
  p{margin:0;color:#5c5c5c;font-size:14px;line-height:1.5}
</style>
</head>
<body>
<main>
  <h1>` + html.EscapeString(title) + `</h1>
  <p>` + html.EscapeString(message) + `</p>
</main>
</body>
</html>`
}

// ExchangeCLIToken exchanges an OAuth authorization code + PKCE verifier at POST /auth/cli/token
// for a long-lived agent key with the same JSON shape as POST /auth/agent-connect.
func (c *Client) ExchangeCLIToken(ctx context.Context, input CLITokenInput) (ConnectedAgent, error) {
	body, err := json.Marshal(input)
	if err != nil {
		return ConnectedAgent{}, err
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, c.Endpoint+"/auth/cli/token", bytes.NewReader(body))
	if err != nil {
		return ConnectedAgent{}, err
	}
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("User-Agent", userAgent())
	response, err := c.HTTP.Do(request)
	if err != nil {
		return ConnectedAgent{}, c.Failure("connection_failed", ServiceUnavailable, "", true)
	}
	defer response.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(response.Body, 65537))
	if err != nil || len(raw) > 65536 {
		return ConnectedAgent{}, c.Failure("response_invalid", "The service's sign-in response is incomplete or too large", "", false)
	}
	if response.StatusCode == http.StatusOK || response.StatusCode == http.StatusCreated {
		return c.decodeConnectedAgent(raw, "The service's sign-in answer was not understood. If an agent now shows in your business's agent settings, disconnect it there and run rastrata login again.")
	}
	if response.StatusCode == http.StatusNotFound || response.StatusCode == http.StatusMethodNotAllowed {
		return ConnectedAgent{}, c.Failure("login_unavailable", "This address does not support browser sign-in. Use https://app.rastrata.com or run rastrata connect CODE.", "", false)
	}
	var refusal struct {
		Code             string `json:"code"`
		Error            string `json:"error"`
		Message          string `json:"message"`
		ErrorDescription string `json:"error_description"`
	}
	_ = json.Unmarshal(raw, &refusal)
	code := refusal.Code
	if code == "" {
		code = refusal.Error
	}
	if code == "" || !regexp.MustCompile(`^[a-z_]{1,60}$`).MatchString(code) {
		code = "login_failed"
	}
	message := refusal.Message
	if message == "" {
		message = refusal.ErrorDescription
	}
	if message == "" || len(message) > 300 {
		message = "The service did not accept the sign-in code. Run rastrata login again."
	}
	retryable := response.StatusCode == http.StatusTooManyRequests || response.StatusCode >= 500 || response.StatusCode == http.StatusConflict
	return ConnectedAgent{}, c.Failure(code, message, "", retryable)
}
