package api

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

// A hosted workspace gives an agent a key, rsa_<id>_<secret>, made on the workspace's Agents page. The key is not sent to the application: it is shown, once a few minutes, to the
// service's sign-in side (POST /auth/agent-token), which answers with a token that lives five minutes, names the workspace and says what the key may do, and the application checks
// that. The command asks for a token when it has none or the one it holds has less than half a minute to live, and once more if the application refuses the one it holds (the
// clocks differ, or the key was ended meanwhile, which the sign-in side then says). A key made here, on this computer (an owner key, an agent token of the installed service), is
// never sent to a service on the internet, and the key of a hosted workspace is sent only to the address it is for.
var agentKeyPattern = regexp.MustCompile(`^rsa_[0-9a-f]{16}_[A-Za-z0-9_-]{43}$`)

// IsAgentKey says whether a credential is the key of a hosted workspace's agent.
func IsAgentKey(value string) bool { return agentKeyPattern.MatchString(value) }

// hostedDomain is the domain the hosted service lives under: the only remote addresses the command talks to.
const hostedDomain = "rastrata.com"

// refreshBefore is how long before a token ends the command asks for the next.
const refreshBefore = 30 * time.Second

// BillingStanding is optional hosted account standing returned alongside an exchanged agent token.
type BillingStanding struct {
	State       string `json:"state"`
	DaysLeft    *int   `json:"daysLeft,omitempty"`
	TrialEndsAt string `json:"trialEndsAt,omitempty"`
	ReadOnly    bool   `json:"readOnly"`
	BillingURL  string `json:"billingUrl,omitempty"`
}

type exchanged struct {
	mutex   sync.Mutex
	token   string
	expires time.Time
	billing *BillingStanding
}

// BillingStanding returns the most recently exchanged hosted billing standing, if any.
func (c *Client) BillingStanding() *BillingStanding {
	if c == nil || c.held == nil {
		return nil
	}
	c.held.mutex.Lock()
	defer c.held.mutex.Unlock()
	if c.held.billing == nil {
		return nil
	}
	copyVal := *c.held.billing
	if c.held.billing.DaysLeft != nil {
		days := *c.held.billing.DaysLeft
		copyVal.DaysLeft = &days
	}
	return &copyVal
}

// loopback says whether a host is this computer.
func loopback(host string) bool { return host == "localhost" || host == "127.0.0.1" }

// hosted says whether a host is the hosted service's: rastrata.com or a name under it.
func hosted(host string) bool {
	return host == hostedDomain || strings.HasSuffix(host, "."+hostedDomain)
}

// endpointAllowed says whether the command talks to this address: this computer over http or https, or the hosted service over https. Nothing else, so that a mistyped or planted
// address does not receive a credential.
func endpointAllowed(u *url.URL) bool {
	host := u.Hostname()
	switch u.Scheme {
	case "http":
		return loopback(host)
	case "https":
		return loopback(host) || hosted(host)
	}
	return false
}

func (c *Client) remote() bool {
	u, err := url.Parse(c.Endpoint)
	return err != nil || !loopback(u.Hostname())
}

func (c *Client) usesKey() bool { return IsAgentKey(c.Credential) }

type cachedToken struct {
	Endpoint  string `json:"endpoint"`
	KeyID     string `json:"keyId"`
	Token     string `json:"token"`
	ExpiresAt string `json:"expiresAt"`
}

func agentKeyID(credential string) string {
	// rsa_<16 hex>_<secret>
	parts := strings.SplitN(credential, "_", 3)
	if len(parts) < 2 {
		return ""
	}
	return parts[1]
}

func tokenCacheFile(cacheDir, endpoint, credential string) string {
	if cacheDir == "" || !IsAgentKey(credential) {
		return ""
	}
	keyID := agentKeyID(credential)
	if keyID == "" {
		return ""
	}
	sum := sha256.Sum256([]byte(endpoint + "\x00" + keyID))
	return filepath.Join(cacheDir, hex.EncodeToString(sum[:16])+".json")
}

// ClearCachedToken removes any cached short-lived JWT file for the given endpoint and agent key.
func ClearCachedToken(cacheDir, endpoint, credential string) {
	if path := tokenCacheFile(cacheDir, endpoint, credential); path != "" {
		_ = os.Remove(path)
	}
}

// ClearAllCachedTokens removes all cached short-lived JWT files in cacheDir.
func ClearAllCachedTokens(cacheDir string) {
	if cacheDir == "" {
		return
	}
	entries, err := os.ReadDir(cacheDir)
	if err != nil {
		return
	}
	for _, entry := range entries {
		if !entry.IsDir() && strings.HasSuffix(entry.Name(), ".json") {
			_ = os.Remove(filepath.Join(cacheDir, entry.Name()))
		}
	}
}

func (c *Client) tokenCachePath() string {
	return tokenCacheFile(c.TokenCacheDir, c.Endpoint, c.Credential)
}

func (c *Client) readCachedToken() (string, time.Time, bool) {
	path := c.tokenCachePath()
	if path == "" {
		return "", time.Time{}, false
	}
	info, err := os.Stat(path)
	if err != nil || !info.Mode().IsRegular() || !isPrivateFile(info) {
		return "", time.Time{}, false
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		return "", time.Time{}, false
	}
	var entry cachedToken
	if json.Unmarshal(raw, &entry) != nil || entry.Token == "" || entry.Endpoint != c.Endpoint || entry.KeyID != agentKeyID(c.Credential) {
		return "", time.Time{}, false
	}
	expires, err := time.Parse(time.RFC3339Nano, entry.ExpiresAt)
	if err != nil || time.Until(expires) <= refreshBefore {
		return "", time.Time{}, false
	}
	return entry.Token, expires, true
}

func (c *Client) writeCachedToken(token string, expires time.Time) {
	path := c.tokenCachePath()
	if path == "" {
		return
	}
	if err := os.MkdirAll(c.TokenCacheDir, 0o700); err != nil {
		return
	}
	raw, err := json.Marshal(cachedToken{
		Endpoint:  c.Endpoint,
		KeyID:     agentKeyID(c.Credential),
		Token:     token,
		ExpiresAt: expires.UTC().Format(time.RFC3339Nano),
	})
	if err != nil {
		return
	}
	tmp, err := os.CreateTemp(c.TokenCacheDir, ".tok-*")
	if err != nil {
		return
	}
	name := tmp.Name()
	defer os.Remove(name)
	if tmp.Chmod(0o600) == nil {
		if _, err := tmp.Write(raw); err == nil && tmp.Close() == nil {
			_ = os.Rename(name, path)
			return
		}
	}
	_ = tmp.Close()
}

func (c *Client) clearCachedToken() {
	if path := c.tokenCachePath(); path != "" {
		_ = os.Remove(path)
	}
}

// bearer is what follows "Bearer " on a request: the credential as it is, a token the service made for the agent key, or nothing. `fresh` asks for a new token even if one is held.
func (c *Client) bearer(ctx context.Context, fresh bool) (string, error) {
	if c.Credential == "" {
		return "", nil
	}
	if !c.usesKey() {
		if c.remote() {
			return "", c.Failure("credential_not_for_this_service", "An owner key or an agent token made on this computer is not sent to a service on the internet. Use a token made in the business's agent settings.", "", false)
		}
		return c.Credential, nil
	}
	if c.held == nil {
		// A client made by hand and not by New: it has no place to keep a token, so each request gets a new one.
		c.held = &exchanged{}
	}
	c.held.mutex.Lock()
	defer c.held.mutex.Unlock()
	if !fresh && c.held.token != "" && time.Until(c.held.expires) > refreshBefore {
		return c.held.token, nil
	}
	if !fresh {
		if token, expires, ok := c.readCachedToken(); ok {
			c.held.token, c.held.expires = token, expires
			return token, nil
		}
	} else {
		c.clearCachedToken()
	}
	token, expires, billing, err := c.exchange(ctx)
	if err != nil {
		c.held.token = ""
		c.held.billing = nil
		return "", err
	}
	c.held.token, c.held.expires, c.held.billing = token, expires, billing
	c.writeCachedToken(token, expires)
	return token, nil
}

// exchange shows the key to the service and gets a token for it. A workspace that is still being prepared is waited for a few times.
func (c *Client) exchange(ctx context.Context) (string, time.Time, *BillingStanding, error) {
	var last error
	for attempt := 0; attempt < 4; attempt++ {
		token, expires, billing, wait, err := c.askForToken(ctx)
		if err == nil {
			return token, expires, billing, nil
		}
		last = err
		if wait == 0 {
			break
		}
		select {
		case <-ctx.Done():
			return "", time.Time{}, nil, c.Failure("connection_failed", ServiceUnavailable, "", true)
		case <-time.After(wait):
		}
	}
	return "", time.Time{}, nil, last
}

// refusedCodes are the sign-in side's words for a key it will not exchange, in the words the application uses for a token, so that what the command says about one is what it
// says about the other.
var refusedCodes = map[string]string{
	"key_invalid": "token_invalid",
	"key_revoked": "token_revoked",
	"key_expired": "token_expired",
}

func (c *Client) askForToken(ctx context.Context) (string, time.Time, *BillingStanding, time.Duration, error) {
	body, _ := json.Marshal(map[string]string{"key": c.Credential})
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, c.Endpoint+"/auth/agent-token", bytes.NewReader(body))
	if err != nil {
		return "", time.Time{}, nil, 0, err
	}
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("User-Agent", userAgent())
	response, err := c.HTTP.Do(request)
	if err != nil {
		return "", time.Time{}, nil, 0, c.Failure("connection_failed", ServiceUnavailable, "", true)
	}
	defer response.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(response.Body, 65537))
	if err != nil || len(raw) > 65536 {
		return "", time.Time{}, nil, 0, c.Failure("response_invalid", "The service's answer to the key is incomplete or too large", "", false)
	}
	if response.StatusCode == http.StatusOK {
		var made struct {
			Token     string           `json:"token"`
			ExpiresIn int              `json:"expiresIn"`
			Billing   *BillingStanding `json:"billing,omitempty"`
		}
		if err := json.Unmarshal(raw, &made); err != nil || made.Token == "" || made.ExpiresIn < 1 || made.ExpiresIn > 3600 {
			return "", time.Time{}, nil, 0, c.Failure("response_invalid", "The service's answer to the key is not a token", "", false)
		}
		return made.Token, time.Now().Add(time.Duration(made.ExpiresIn) * time.Second), made.Billing, 0, nil
	}
	var refusal struct {
		Code    string `json:"code"`
		Message string `json:"message"`
	}
	_ = json.Unmarshal(raw, &refusal)
	code, known := refusedCodes[refusal.Code]
	if !known {
		code = refusal.Code
	}
	if code == "" || !regexp.MustCompile(`^[a-z_]{1,60}$`).MatchString(code) {
		code = "exchange_failed"
	}
	message := refusal.Message
	if message == "" || len(message) > 300 {
		message = "The service did not accept the key."
	}
	if response.StatusCode == http.StatusNotFound {
		// A service on this computer, or any that has no door for a hosted business's key: the key is for another address.
		return "", time.Time{}, nil, 0, c.Failure("exchange_unavailable", "This address does not take the key of a hosted business's agent. Set RASTRATA_API_URL to the business's address, https://app.rastrata.com, or use a token made by this computer's own service.", "", false)
	}
	retryable := response.StatusCode == http.StatusTooManyRequests || response.StatusCode >= 500 || response.StatusCode == http.StatusConflict
	var wait time.Duration
	if response.StatusCode == http.StatusConflict {
		// Still being prepared: ask again as soon as the service says, a few times.
		seconds, _ := strconv.Atoi(response.Header.Get("Retry-After"))
		if seconds < 1 || seconds > 5 {
			seconds = 2
		}
		wait = time.Duration(seconds) * time.Second
	}
	return "", time.Time{}, nil, wait, c.Failure(code, message, "", retryable)
}

// do sends a request with the credential the endpoint is to have. A request refused as unauthenticated while a token made for an agent key is held is sent once more with a new token:
// the operation identity in it makes that safe.
func (c *Client) do(ctx context.Context, build func() (*http.Request, error)) (*http.Response, error) {
	bearer, err := c.bearer(ctx, false)
	if err != nil {
		return nil, err
	}
	for attempt := 0; ; attempt++ {
		request, err := build()
		if err != nil {
			return nil, err
		}
		if bearer != "" {
			request.Header.Set("Authorization", "Bearer "+bearer)
		}
		response, err := c.HTTP.Do(request)
		if err != nil || response.StatusCode != http.StatusUnauthorized || !c.usesKey() || attempt > 0 {
			return response, err
		}
		_ = response.Body.Close()
		if bearer, err = c.bearer(ctx, true); err != nil {
			return nil, err
		}
	}
}

// asFailure turns an error from do into the failure to report: the service's refusal of the key as it was, anything else as a connection that did not work.
func (c *Client) asFailure(err error, code, message, operationID string, retryable bool) *Error {
	var failure *Error
	if errors.As(err, &failure) {
		if failure.Response.OperationID == "" && operationID != "" {
			failure.Response.OperationID = operationID
		}
		return failure
	}
	return c.Failure(code, message, operationID, retryable)
}
