package cli

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/Gant-Street/rastrata/apps/terminal/internal/api"
)

// pluginEgress is the only door a local plugin has to the network. It listens on loopback (or on a
// Unix socket that the Linux sandbox bridges to loopback) and does two jobs:
//
//   - It is the HTTPS proxy for provider requests: a CONNECT goes through only to a hostname the
//     owner approved for this plugin, on an address on the public internet, and the TLS inside the
//     tunnel stays between the plugin and the provider.
//   - It stands in for the Rastrata service: the plugin's runner sends plugins.status, plugins.push
//     and its uploads here, and they are passed on with the owner's token, which the plugin never
//     sees. Nothing else is passed on.
//
// The sandbox makes this the only address the plugin can reach. Where there is no sandbox, a
// plugin's ordinary requests still come through here, but a plugin written to get around it can.
type pluginEgress struct {
	pluginID string
	bookID   string
	allowed  map[string]bool
	// upstream is the Rastrata service the runner's requests go on to. A dry run never sends the
	// runner's requests there (dryRun), but may still ask it what the owner approved.
	upstream *url.URL
	token    string
	dryRun   bool

	resolve func(ctx context.Context, host string) ([]net.IPAddr, error)
	dial    func(ctx context.Context, network, address string) (net.Conn, error)
	allowIP func(ip net.IP) bool
	forward *http.Client

	mu      sync.Mutex
	blocked map[string]bool

	server   *http.Server
	listener net.Listener
}

// pluginEgressJSONLimit bounds a plugins.status or plugins.push body; the service's own limit is
// far smaller. pluginEgressUploadLimit bounds one upload passed on to /v1/uploads.
const (
	pluginEgressJSONLimit   = 4 << 20
	pluginEgressUploadLimit = 64 << 20
)

// newPluginEgressHook lets tests point the proxy at local servers. It is never set outside tests.
var newPluginEgressHook func(*pluginEgress)

func newPluginEgress(pluginID, bookID string, domains []string, upstream *url.URL, token string, dryRun bool) *pluginEgress {
	allowed := make(map[string]bool, len(domains))
	for _, domain := range domains {
		allowed[normalizePluginHost(domain)] = true
	}
	dialer := &net.Dialer{Timeout: 30 * time.Second, KeepAlive: 30 * time.Second}
	transport := http.DefaultTransport.(*http.Transport).Clone()
	// The runner's own requests to Rastrata never used a proxy; neither does this hop.
	transport.Proxy = nil
	e := &pluginEgress{
		pluginID: pluginID,
		bookID:   bookID,
		allowed:  allowed,
		upstream: upstream,
		token:    token,
		dryRun:   dryRun,
		resolve:  net.DefaultResolver.LookupIPAddr,
		dial:     dialer.DialContext,
		allowIP:  pluginPublicIP,
		forward: &http.Client{
			Transport: transport,
			// The token goes only to the service it was set for.
			CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
		},
		blocked: map[string]bool{},
	}
	if newPluginEgressHook != nil {
		newPluginEgressHook(e)
	}
	return e
}

func normalizePluginHost(host string) string {
	return strings.TrimSuffix(strings.ToLower(strings.TrimSpace(host)), ".")
}

// start serves on the given listener until close is called.
func (e *pluginEgress) start(listener net.Listener) {
	e.listener = listener
	e.server = &http.Server{Handler: e, ReadHeaderTimeout: 30 * time.Second}
	go func() { _ = e.server.Serve(listener) }()
}

func (e *pluginEgress) close() {
	if e.server != nil {
		_ = e.server.Close()
	}
}

// blockedHosts lists, sorted, the hosts the plugin tried to reach and was refused.
func (e *pluginEgress) blockedHosts() []string {
	e.mu.Lock()
	defer e.mu.Unlock()
	hosts := make([]string, 0, len(e.blocked))
	for host := range e.blocked {
		hosts = append(hosts, host)
	}
	sort.Strings(hosts)
	return hosts
}

func (e *pluginEgress) block(w http.ResponseWriter, host, reason string) {
	e.mu.Lock()
	e.blocked[host] = true
	e.mu.Unlock()
	http.Error(w, "Rastrata refused this request: "+reason, http.StatusForbidden)
}

func (e *pluginEgress) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodConnect {
		e.connect(w, r)
		return
	}
	if r.URL.IsAbs() || r.URL.Host != "" {
		host := normalizePluginHost(r.URL.Hostname())
		e.block(w, host, "plugins reach the internet only over HTTPS, to the domains approved for them.")
		return
	}
	e.gateway(w, r)
}

func (e *pluginEgress) connect(w http.ResponseWriter, r *http.Request) {
	host, port, err := net.SplitHostPort(r.Host)
	host = normalizePluginHost(host)
	if err != nil || port == "" {
		e.block(w, host, "the address has no port.")
		return
	}
	if !e.allowed[host] {
		e.block(w, host, host+" is not one of the domains approved for this plugin.")
		return
	}
	addresses, err := e.resolve(r.Context(), host)
	if err != nil || len(addresses) == 0 {
		http.Error(w, "Rastrata could not look up "+host+".", http.StatusBadGateway)
		return
	}
	// Every address must be public: a domain that points at this computer or the local network
	// would let a plugin reach what the sandbox keeps from it.
	for _, address := range addresses {
		if !e.allowIP(address.IP) {
			e.block(w, host, host+" points to a private or local network address.")
			return
		}
	}
	var upstream net.Conn
	for _, address := range addresses {
		upstream, err = e.dial(r.Context(), "tcp", net.JoinHostPort(address.IP.String(), port))
		if err == nil {
			break
		}
	}
	if upstream == nil {
		http.Error(w, "Rastrata could not connect to "+host+".", http.StatusBadGateway)
		return
	}
	hijacker, ok := w.(http.Hijacker)
	if !ok {
		_ = upstream.Close()
		http.Error(w, "proxy tunnel unavailable", http.StatusInternalServerError)
		return
	}
	client, buffered, err := hijacker.Hijack()
	if err != nil {
		_ = upstream.Close()
		return
	}
	if _, err := client.Write([]byte("HTTP/1.1 200 Connection Established\r\n\r\n")); err != nil {
		_ = client.Close()
		_ = upstream.Close()
		return
	}
	if n := buffered.Reader.Buffered(); n > 0 {
		pending, _ := buffered.Reader.Peek(n)
		if _, err := upstream.Write(pending); err != nil {
			_ = client.Close()
			_ = upstream.Close()
			return
		}
	}
	go pluginTunnel(client, upstream)
}

// pluginTunnel copies bytes both ways until either side finishes, then closes both.
func pluginTunnel(a, b net.Conn) {
	var once sync.Once
	done := func() {
		once.Do(func() {
			_ = a.Close()
			_ = b.Close()
		})
	}
	go func() {
		_, _ = io.Copy(b, a)
		done()
	}()
	_, _ = io.Copy(a, b)
	done()
}

// pluginPublicIP reports whether an address is on the public internet.
func pluginPublicIP(ip net.IP) bool {
	if ip == nil || ip.IsLoopback() || ip.IsPrivate() || ip.IsUnspecified() ||
		ip.IsLinkLocalUnicast() || ip.IsLinkLocalMulticast() || ip.IsInterfaceLocalMulticast() || ip.IsMulticast() {
		return false
	}
	if v4 := ip.To4(); v4 != nil {
		switch {
		case v4[0] == 0: // "this network"
			return false
		case v4[0] == 100 && v4[1]&0xc0 == 64: // 100.64.0.0/10, carrier-grade NAT
			return false
		case v4[0] == 192 && v4[1] == 0 && v4[2] == 0: // 192.0.0.0/24, protocol assignments
			return false
		case v4[0] == 198 && v4[1]&0xfe == 18: // 198.18.0.0/15, benchmarking
			return false
		case v4[0] >= 240: // reserved and broadcast
			return false
		}
	}
	return true
}

// pluginGatewayPaths are the only Rastrata requests the plugin runner makes, in every published
// version of the SDK.
var pluginGatewayPaths = map[string]bool{
	"/v1/plugins.status": true,
	"/v1/plugins.push":   true,
	"/v1/uploads":        true,
}

func (e *pluginEgress) gateway(w http.ResponseWriter, r *http.Request) {
	if e.dryRun || e.upstream == nil {
		http.Error(w, "Rastrata refused this request: a dry run does not send anything to Rastrata.", http.StatusForbidden)
		return
	}
	if r.Method != http.MethodPost || !pluginGatewayPaths[r.URL.Path] {
		http.Error(w, "Rastrata refused this request: a plugin may only read its status, push its lines and upload its files.", http.StatusForbidden)
		return
	}
	var body io.Reader
	length := r.ContentLength
	if r.URL.Path == "/v1/uploads" {
		purpose := r.Header.Get("X-Upload-For")
		if purpose != "plugin" && purpose != "evidence" {
			http.Error(w, "Rastrata refused this request: a plugin uploads only its raw data and its evidence.", http.StatusForbidden)
			return
		}
		body = http.MaxBytesReader(w, r.Body, pluginEgressUploadLimit)
	} else {
		raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, pluginEgressJSONLimit))
		if err != nil {
			http.Error(w, "request too large", http.StatusRequestEntityTooLarge)
			return
		}
		var envelope struct {
			BookID string `json:"bookId"`
			Input  struct {
				PluginID string `json:"pluginId"`
			} `json:"input"`
		}
		if err := json.Unmarshal(raw, &envelope); err != nil || envelope.Input.PluginID != e.pluginID || envelope.BookID != e.bookID {
			http.Error(w, "Rastrata refused this request: a plugin may only act for itself, in this book.", http.StatusForbidden)
			return
		}
		body = bytes.NewReader(raw)
		length = int64(len(raw))
	}
	target := *e.upstream
	target.Path = r.URL.Path
	target.RawPath = ""
	target.RawQuery = ""
	request, err := http.NewRequestWithContext(r.Context(), http.MethodPost, target.String(), body)
	if err != nil {
		http.Error(w, "bad request", http.StatusBadRequest)
		return
	}
	request.ContentLength = length
	copyPluginHeaders(request.Header, r.Header)
	request.Header.Del("Authorization")
	if e.token != "" {
		request.Header.Set("Authorization", "Bearer "+e.token)
	}
	response, err := e.forward.Do(request)
	if err != nil {
		http.Error(w, "Rastrata service unavailable: "+redactPluginToken(err.Error(), e.token), http.StatusBadGateway)
		return
	}
	defer response.Body.Close()
	copyPluginHeaders(w.Header(), response.Header)
	w.WriteHeader(response.StatusCode)
	_, _ = io.Copy(w, response.Body)
}

func redactPluginToken(message, token string) string {
	if token == "" {
		return message
	}
	return strings.ReplaceAll(message, token, "[redacted]")
}

// pluginHopHeaders are not passed through the gateway: they describe one connection, not the
// request, or they carry credentials the gateway sets itself.
var pluginHopHeaders = map[string]bool{
	"Authorization":       true,
	"Connection":          true,
	"Cookie":              true,
	"Host":                true,
	"Keep-Alive":          true,
	"Proxy-Authenticate":  true,
	"Proxy-Authorization": true,
	"Proxy-Connection":    true,
	"Set-Cookie":          true,
	"Te":                  true,
	"Trailer":             true,
	"Transfer-Encoding":   true,
	"Upgrade":             true,
}

func copyPluginHeaders(to, from http.Header) {
	for name, values := range from {
		if pluginHopHeaders[http.CanonicalHeaderKey(name)] {
			continue
		}
		for _, value := range values {
			to.Add(name, value)
		}
	}
}

// pluginApproval is what the service holds for an installed plugin: the domains the owner
// approved when installing it.
type pluginApproval struct {
	Installed bool
	Domains   []string
}

var errPluginStatusUnavailable = errors.New("plugin status unavailable")

// approval asks the service, as the runner would, for the plugin's installed record. A plugin that
// is not installed returns Installed false and no error; a service that cannot be asked returns
// errPluginStatusUnavailable wrapped with the reason; a refusal returns an *api.Error.
func (e *pluginEgress) approval(ctx context.Context) (pluginApproval, error) {
	if e.upstream == nil {
		return pluginApproval{}, errPluginStatusUnavailable
	}
	payload, _ := json.Marshal(map[string]any{
		"version": api.Version,
		"bookId":  e.bookID,
		"input":   map[string]any{"pluginId": e.pluginID},
	})
	target := *e.upstream
	target.Path = "/v1/plugins.status"
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, target.String(), bytes.NewReader(payload))
	if err != nil {
		return pluginApproval{}, fmt.Errorf("%w: %v", errPluginStatusUnavailable, err)
	}
	request.Header.Set("Content-Type", "application/json")
	if e.token != "" {
		request.Header.Set("Authorization", "Bearer "+e.token)
	}
	response, err := e.forward.Do(request)
	if err != nil {
		return pluginApproval{}, fmt.Errorf("%w: %s", errPluginStatusUnavailable, redactPluginToken(err.Error(), e.token))
	}
	defer response.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(response.Body, pluginEgressJSONLimit))
	if err != nil {
		return pluginApproval{}, fmt.Errorf("%w: %v", errPluginStatusUnavailable, err)
	}
	var envelope struct {
		OK   bool `json:"ok"`
		Data *struct {
			Domains []string `json:"domains"`
		} `json:"data"`
		Error *struct {
			Code    string `json:"code"`
			Message string `json:"message"`
		} `json:"error"`
	}
	if err := json.Unmarshal(raw, &envelope); err != nil {
		return pluginApproval{}, fmt.Errorf("%w: HTTP %d", errPluginStatusUnavailable, response.StatusCode)
	}
	if envelope.OK && envelope.Data != nil {
		return pluginApproval{Installed: true, Domains: envelope.Data.Domains}, nil
	}
	if envelope.Error != nil && envelope.Error.Code == "plugin_not_installed" {
		return pluginApproval{}, nil
	}
	code, message := fmt.Sprintf("http_%d", response.StatusCode), "the service refused plugins.status"
	if envelope.Error != nil {
		code, message = envelope.Error.Code, envelope.Error.Message
	}
	return pluginApproval{}, &pluginStatusError{Code: code, Message: redactPluginToken(message, e.token)}
}

type pluginStatusError struct {
	Code    string
	Message string
}

func (e *pluginStatusError) Error() string { return e.Code + ": " + e.Message }

// unapprovedPluginDomains lists the domains a plugin's manifest names that the owner did not
// approve when installing it.
func unapprovedPluginDomains(manifest, approved []string) []string {
	ok := make(map[string]bool, len(approved))
	for _, domain := range approved {
		ok[normalizePluginHost(domain)] = true
	}
	var extra []string
	for _, domain := range manifest {
		if !ok[normalizePluginHost(domain)] {
			extra = append(extra, domain)
		}
	}
	return extra
}

// pluginChildEnvHook adds variables to the plugin's environment in tests. It is never set outside
// tests.
var pluginChildEnvHook []string

// clientPluginApproval asks the service for the plugin's installed record through the command's
// own client, which exchanges a hosted workspace's key for a token first. It is used when no
// plugin token was given.
func clientPluginApproval(c *api.Client, pluginID string) func(context.Context) (pluginApproval, error) {
	return func(ctx context.Context) (pluginApproval, error) {
		response, err := c.Call(ctx, "plugins.status", map[string]any{"pluginId": pluginID}, "")
		if err != nil {
			var refused *api.Error
			if errors.As(err, &refused) && refused.Response.Error != nil {
				if refused.Response.Error.Code == "plugin_not_installed" {
					return pluginApproval{}, nil
				}
				return pluginApproval{}, &pluginStatusError{Code: refused.Response.Error.Code, Message: refused.Response.Error.Message}
			}
			return pluginApproval{}, fmt.Errorf("%w: %v", errPluginStatusUnavailable, err)
		}
		var data struct {
			Domains []string `json:"domains"`
		}
		if err := json.Unmarshal(response.Data, &data); err != nil {
			return pluginApproval{}, fmt.Errorf("%w: %v", errPluginStatusUnavailable, err)
		}
		return pluginApproval{Installed: true, Domains: data.Domains}, nil
	}
}

// checkPluginApproval refuses a copy of a plugin that asks for domains the owner did not approve
// when installing it, the way a browser holds back an extension update that asks for more. A sync
// needs the plugin installed; a dry run checks when the service can tell it, and otherwise runs
// with the domains in the plugin's own manifest. ask reads the installed record. It returns an
// error code, message and exit code, or an empty code.
func checkPluginApproval(ctx context.Context, ask func(context.Context) (pluginApproval, error), manifest pluginManifestFile, target string, dryRun bool) (string, string, int) {
	var approval pluginApproval
	var err error
	if dryRun {
		short, cancel := context.WithTimeout(ctx, 3*time.Second)
		approval, err = ask(short)
		cancel()
		if err != nil || !approval.Installed {
			return "", "", 0
		}
	} else {
		for attempt := 1; ; attempt++ {
			approval, err = ask(ctx)
			if !errors.Is(err, errPluginStatusUnavailable) || attempt == 3 {
				break
			}
			select {
			case <-ctx.Done():
			case <-time.After(time.Duration(attempt) * 500 * time.Millisecond):
			}
		}
		var refused *pluginStatusError
		switch {
		case errors.As(err, &refused):
			return refused.Code, "Rastrata could not read " + manifest.ID + "'s status: " + refused.Message, 3
		case err != nil:
			return "service_unavailable", "Rastrata could not be reached to check " + manifest.ID + ": " + strings.TrimPrefix(err.Error(), errPluginStatusUnavailable.Error()+": "), 4
		case !approval.Installed:
			return "plugin_not_installed", manifest.Name + " is not installed in this book. Install it first: rastrata plugin install " + target, 3
		}
	}
	if extra := unapprovedPluginDomains(manifest.Domains, approval.Domains); len(extra) > 0 {
		return "plugin_domains_not_approved", fmt.Sprintf(
			"This copy of %s asks to reach %s, which was not approved when it was installed. Check why the plugin changed, then run `rastrata plugin install %s` to see its domains and approve them.",
			manifest.Name, strings.Join(extra, ", "), target,
		), 3
	}
	return "", "", 0
}
