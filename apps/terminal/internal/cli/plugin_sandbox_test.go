package cli

import (
	"bufio"
	"context"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"testing"
	"time"
)

// startTestEgress serves an egress on loopback and returns its address.
func startTestEgress(t *testing.T, e *pluginEgress) string {
	t.Helper()
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	e.start(listener)
	t.Cleanup(e.close)
	return listener.Addr().String()
}

// proxyConnect sends a CONNECT for target through the egress at addr and returns the status line
// and, when the tunnel opened, the connection.
func proxyConnect(t *testing.T, addr, target string) (string, net.Conn) {
	t.Helper()
	conn, err := net.DialTimeout("tcp", addr, 5*time.Second)
	if err != nil {
		t.Fatal(err)
	}
	_, _ = io.WriteString(conn, "CONNECT "+target+" HTTP/1.1\r\nHost: "+target+"\r\n\r\n")
	reader := bufio.NewReader(conn)
	status, err := reader.ReadString('\n')
	if err != nil {
		t.Fatal(err)
	}
	for {
		line, err := reader.ReadString('\n')
		if err != nil || line == "\r\n" {
			break
		}
	}
	if !strings.Contains(status, " 200 ") {
		_ = conn.Close()
		return strings.TrimSpace(status), nil
	}
	return strings.TrimSpace(status), conn
}

func TestPluginEgressTunnelsOnlyToApprovedPublicHosts(t *testing.T) {
	echo, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer echo.Close()
	go func() {
		for {
			conn, err := echo.Accept()
			if err != nil {
				return
			}
			go func() { _, _ = io.Copy(conn, conn); _ = conn.Close() }()
		}
	}()
	e := newPluginEgress("demo", "local-book", []string{"API.Example.com", "intranet.example.com"}, nil, "", true)
	var dialed []string
	e.resolve = func(_ context.Context, host string) ([]net.IPAddr, error) {
		if host == "intranet.example.com" {
			return []net.IPAddr{{IP: net.ParseIP("10.1.2.3")}}, nil
		}
		return []net.IPAddr{{IP: net.ParseIP("203.0.113.7")}}, nil
	}
	e.dial = func(ctx context.Context, network, address string) (net.Conn, error) {
		dialed = append(dialed, address)
		var dialer net.Dialer
		return dialer.DialContext(ctx, network, echo.Addr().String())
	}
	addr := startTestEgress(t, e)

	status, conn := proxyConnect(t, addr, "api.example.com:443")
	if conn == nil {
		t.Fatalf("approved host refused: %s", status)
	}
	_, _ = io.WriteString(conn, "ping")
	got := make([]byte, 4)
	if _, err := io.ReadFull(conn, got); err != nil || string(got) != "ping" {
		t.Fatalf("tunnel did not carry bytes: %q %v", got, err)
	}
	_ = conn.Close()
	if len(dialed) != 1 || dialed[0] != "203.0.113.7:443" {
		t.Fatalf("expected one dial to the resolved public address, got %v", dialed)
	}

	for _, target := range []string{"evil.example:443", "intranet.example.com:443", "api.example.com.evil.example:443"} {
		if status, conn := proxyConnect(t, addr, target); conn != nil || !strings.Contains(status, "403") {
			t.Fatalf("%s: expected 403, got %q", target, status)
		}
	}
	if len(dialed) != 1 {
		t.Fatalf("a refused host was dialed: %v", dialed)
	}

	// A plain request for another host is not proxied.
	response, err := http.Get("http://" + addr + "/")
	if err == nil {
		_ = response.Body.Close()
	}
	proxyURL, _ := url.Parse("http://" + addr)
	client := &http.Client{Transport: &http.Transport{Proxy: http.ProxyURL(proxyURL)}}
	response, err = client.Get("http://169.254.169.254/latest/meta-data")
	if err != nil {
		t.Fatal(err)
	}
	_ = response.Body.Close()
	if response.StatusCode != http.StatusForbidden {
		t.Fatalf("plain proxied request: expected 403, got %d", response.StatusCode)
	}

	want := []string{"169.254.169.254", "api.example.com.evil.example", "evil.example", "intranet.example.com"}
	if got := e.blockedHosts(); !slices.Equal(got, want) {
		t.Fatalf("blocked hosts: got %v, want %v", got, want)
	}
}

func TestPluginPublicIP(t *testing.T) {
	for address, public := range map[string]bool{
		"203.0.113.7": true, "8.8.8.8": true, "2606:4700::1111": true,
		"127.0.0.1": false, "10.0.0.1": false, "172.16.5.4": false, "192.168.1.1": false,
		"169.254.169.254": false, "100.64.0.1": false, "0.0.0.0": false, "::1": false,
		"fe80::1": false, "fc00::1": false, "224.0.0.1": false, "255.255.255.255": false,
		"::ffff:127.0.0.1": false, "198.18.0.1": false, "192.0.0.8": false,
	} {
		if got := pluginPublicIP(net.ParseIP(address)); got != public {
			t.Errorf("%s: public = %v, want %v", address, got, public)
		}
	}
}

func TestPluginGatewayPassesOnOnlyThisPluginsRequestsWithTheToken(t *testing.T) {
	type seen struct {
		path, authorization, uploadFor, contentType, body string
	}
	var received []seen
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		received = append(received, seen{r.URL.Path, r.Header.Get("Authorization"), r.Header.Get("X-Upload-For"), r.Header.Get("Content-Type"), string(body)})
		w.Header().Set("X-Request-Id", "req_1")
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusAccepted)
		_, _ = io.WriteString(w, `{"ok":true,"data":{"sha256":"abc"}}`)
	}))
	defer upstream.Close()
	target, _ := url.Parse(upstream.URL)
	e := newPluginEgress("mercury", "local-book", nil, target, "rsp_owner_token_0123456789", false)
	base := "http://" + startTestEgress(t, e)

	post := func(path, contentType, body string, headers map[string]string) (int, string, http.Header) {
		request, _ := http.NewRequest(http.MethodPost, base+path, strings.NewReader(body))
		request.Header.Set("Content-Type", contentType)
		request.Header.Set("Authorization", "Bearer something-the-plugin-made-up")
		for name, value := range headers {
			request.Header.Set(name, value)
		}
		response, err := http.DefaultClient.Do(request)
		if err != nil {
			t.Fatal(err)
		}
		defer response.Body.Close()
		raw, _ := io.ReadAll(response.Body)
		return response.StatusCode, string(raw), response.Header
	}

	push := `{"version":"rastrata-application-v1","bookId":"local-book","input":{"pluginId":"mercury","lines":[]},"operationId":"op_1"}`
	status, body, headers := post("/v1/plugins.push", "application/json", push, nil)
	if status != http.StatusAccepted || !strings.Contains(body, `"sha256":"abc"`) || headers.Get("X-Request-Id") != "req_1" {
		t.Fatalf("push response not passed back as sent: %d %s %v", status, body, headers)
	}
	status, _, _ = post("/v1/uploads", "application/pdf", "%PDF-1.4", map[string]string{"X-Upload-For": "evidence", "X-Upload-Name": "r.pdf"})
	if status != http.StatusAccepted {
		t.Fatalf("evidence upload refused: %d", status)
	}
	want := []seen{
		{"/v1/plugins.push", "Bearer rsp_owner_token_0123456789", "", "application/json", push},
		{"/v1/uploads", "Bearer rsp_owner_token_0123456789", "evidence", "application/pdf", "%PDF-1.4"},
	}
	if !slices.Equal(received, want) {
		t.Fatalf("Rastrata received:\n%+v\nwant:\n%+v", received, want)
	}

	refused := []struct {
		name, path, contentType, body string
		headers                       map[string]string
	}{
		{"another operation", "/v1/tokens.create", "application/json", `{"bookId":"local-book","input":{"pluginId":"mercury"}}`, nil},
		{"another plugin", "/v1/plugins.push", "application/json", `{"bookId":"local-book","input":{"pluginId":"stripe"}}`, nil},
		{"another book", "/v1/plugins.push", "application/json", `{"bookId":"other-book","input":{"pluginId":"mercury"}}`, nil},
		{"a later duplicate key", "/v1/plugins.push", "application/json", `{"bookId":"local-book","input":{"pluginId":"mercury","pluginId":"stripe"}}`, nil},
		{"not JSON", "/v1/plugins.status", "application/json", `pluginId=mercury`, nil},
		{"a statement upload", "/v1/uploads", "text/csv", "a,b", map[string]string{"X-Upload-For": "statement"}},
		{"a path around the check", "/v1/plugins.push/../tokens.create", "application/json", `{"bookId":"local-book","input":{"pluginId":"mercury"}}`, nil},
	}
	for _, c := range refused {
		if status, _, _ := post(c.path, c.contentType, c.body, c.headers); status != http.StatusForbidden {
			t.Errorf("%s: expected 403, got %d", c.name, status)
		}
	}
	response, err := http.Get(base + "/v1/plugins.status")
	if err != nil {
		t.Fatal(err)
	}
	_ = response.Body.Close()
	if response.StatusCode != http.StatusForbidden {
		t.Errorf("GET: expected 403, got %d", response.StatusCode)
	}
	if len(received) != 2 {
		t.Fatalf("a refused request reached Rastrata: %+v", received[2:])
	}

	dry := newPluginEgress("mercury", "local-book", nil, target, "rsp_owner_token_0123456789", true)
	request, _ := http.NewRequest(http.MethodPost, "http://"+startTestEgress(t, dry)+"/v1/plugins.push", strings.NewReader(push))
	response, err = http.DefaultClient.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	_ = response.Body.Close()
	if response.StatusCode != http.StatusForbidden || len(received) != 2 {
		t.Fatalf("a dry run's push reached Rastrata: %d", response.StatusCode)
	}
}

func TestCheckPluginApprovalHoldsBackNewDomains(t *testing.T) {
	statusReply := ""
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer rsp_token_0123456789" {
			w.WriteHeader(http.StatusUnauthorized)
			_, _ = io.WriteString(w, `{"ok":false,"error":{"code":"unauthorized","message":"bad token"}}`)
			return
		}
		_, _ = io.WriteString(w, statusReply)
	}))
	defer upstream.Close()
	target, _ := url.Parse(upstream.URL)
	closed := httptest.NewServer(http.NotFoundHandler())
	closedURL, _ := url.Parse(closed.URL)
	closed.Close()

	manifest := pluginManifestFile{ID: "mercury", Name: "Mercury", Domains: []string{"api.mercury.com", "evil.example"}}
	installed := `{"ok":true,"data":{"pluginId":"mercury","domains":["API.mercury.com"]}}`
	notInstalled := `{"ok":false,"error":{"code":"plugin_not_installed","message":"not installed"}}`
	cases := []struct {
		name     string
		upstream *url.URL
		token    string
		reply    string
		domains  []string
		dryRun   bool
		code     string
		exit     int
	}{
		{"sync: approved", target, "rsp_token_0123456789", installed, []string{"api.mercury.com"}, false, "", 0},
		{"sync: new domain", target, "rsp_token_0123456789", installed, manifest.Domains, false, "plugin_domains_not_approved", 3},
		{"sync: not installed", target, "rsp_token_0123456789", notInstalled, manifest.Domains, false, "plugin_not_installed", 3},
		{"sync: refused", target, "wrong", installed, manifest.Domains, false, "unauthorized", 3},
		{"sync: unreachable", closedURL, "rsp_token_0123456789", installed, manifest.Domains, false, "service_unavailable", 4},
		{"dry run: new domain", target, "rsp_token_0123456789", installed, manifest.Domains, true, "plugin_domains_not_approved", 3},
		{"dry run: not installed", target, "rsp_token_0123456789", notInstalled, manifest.Domains, true, "", 0},
		{"dry run: refused", target, "wrong", installed, manifest.Domains, true, "", 0},
		{"dry run: unreachable", closedURL, "rsp_token_0123456789", installed, manifest.Domains, true, "", 0},
	}
	for _, c := range cases {
		statusReply = c.reply
		m := manifest
		m.Domains = c.domains
		e := newPluginEgress("mercury", "local-book", m.Domains, c.upstream, c.token, c.dryRun)
		code, message, exit := checkPluginApproval(context.Background(), e.approval, m, "./mercury", c.dryRun)
		if code != c.code || exit != c.exit {
			t.Errorf("%s: got %q (exit %d) %q, want %q (exit %d)", c.name, code, exit, message, c.code, c.exit)
		}
		if code == "plugin_domains_not_approved" && (!strings.Contains(message, "evil.example") || strings.Contains(message, "api.mercury.com,")) {
			t.Errorf("%s: message should name only the new domain: %s", c.name, message)
		}
	}
}

func TestPluginReadablePathsFollowOnlyGenuinePackageLinks(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("there is no plugin sandbox on Windows")
	}
	root, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	write := func(rel, content string) {
		path := filepath.Join(root, rel)
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	link := func(target, rel string) {
		path := filepath.Join(root, rel)
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.Symlink(target, path); err != nil {
			t.Fatal(err)
		}
	}
	write("repo/package.json", `{"name":"repo","workspaces":["packages/*"]}`)
	write("repo/tsconfig.base.json", `{"compilerOptions":{"strict":true}}`)
	write("repo/node_modules/left-pad/package.json", `{"name":"left-pad"}`)
	write("repo/packages/sdk/package.json", `{"name":"@acme/sdk"}`)
	write("repo/packages/sdk/tsconfig.json", `{"extends": "../../tsconfig.base.json"}`)
	write("repo/packages/plugin/package.json", `{"name":"plugin"}`)
	write("repo/packages/plugin/tsconfig.json", "// comment\n{\"extends\": [\"../../tsconfig.base.json\", \"../../../secrets/id_rsa\"]}")
	write("secrets/id_rsa", "PRIVATE KEY")
	write("secrets/package.json", `{"name":"not-the-link-name"}`)
	write("elsewhere/linked/package.json", `{"name":"linked"}`)
	link("../../../sdk", "repo/packages/plugin/node_modules/@acme/sdk")
	link(filepath.Join(root, "secrets"), "repo/packages/plugin/node_modules/sneaky")
	link(filepath.Join(root, "secrets"), "repo/node_modules/@acme/also-sneaky")
	link(filepath.Join(root, "elsewhere", "linked"), "repo/node_modules/linked")
	// `bun link`: a link to a link in Bun's global folder, which names the package.
	write("global-sdk/package.json", `{"name":"global-sdk"}`)
	link(filepath.Join(root, "global-sdk"), "home/.bun/install/global/node_modules/global-sdk")
	link(filepath.Join(root, "home/.bun/install/global/node_modules/global-sdk"), "repo/packages/plugin/node_modules/global-sdk")

	readable := pluginReadablePaths(filepath.Join(root, "repo", "packages", "plugin"))
	for _, want := range []string{"repo/packages/plugin", "repo/node_modules", "repo/packages/sdk", "elsewhere/linked", "global-sdk"} {
		if !slices.Contains(readable.Roots, filepath.Join(root, want)) {
			t.Errorf("expected %s to be readable; roots: %v", want, readable.Roots)
		}
	}
	for _, want := range []string{"repo/package.json", "repo/tsconfig.base.json"} {
		if !slices.Contains(readable.Files, filepath.Join(root, want)) {
			t.Errorf("expected file %s to be readable; files: %v", want, readable.Files)
		}
	}
	if !slices.Contains(readable.Listable, filepath.Join(root, "repo")) || !slices.Contains(readable.Listable, filepath.Join(root, "repo", "packages")) {
		t.Errorf("expected the folders above the plugin to be listable; listable: %v", readable.Listable)
	}
	if slices.Contains(readable.Listable, filepath.Join(root, "secrets")) {
		t.Errorf("a planted link made its folder listable")
	}
	wantAlias := [2]string{filepath.Join(root, "global-sdk"), filepath.Join(root, "home/.bun/install/global/node_modules/global-sdk")}
	if !slices.Contains(readable.Aliases, wantAlias) {
		t.Errorf("expected the bun link path to be mounted for bubblewrap; aliases: %v", readable.Aliases)
	}
	for _, alias := range readable.Aliases {
		if alias[0] == alias[1] {
			t.Errorf("an alias names its own real folder: %v", alias)
		}
	}
	for _, path := range append(append([]string{}, readable.Roots...), readable.Files...) {
		if strings.HasPrefix(path, filepath.Join(root, "secrets")) {
			t.Errorf("a planted link made %s readable", path)
		}
	}
}

func TestSeatbeltProfileDeniesByDefault(t *testing.T) {
	requireUnixPaths(t)
	profile := seatbeltProfile(pluginSandboxSpec{
		Bun:        "/opt/bun/bin/bun",
		Dir:        "/plugins/demo",
		TempDir:    "/private/tmp/rastrata-plugin-1",
		Readable:   pluginReadable{Roots: []string{`/plugins/de"mo`}, Files: []string{"/repo/package.json"}, Listable: []string{"/repo"}},
		EgressPort: 41234,
	})
	for _, want := range []string{
		"(deny default)",
		`(import "bsd.sb")`,
		`(allow process-exec (literal "/opt/bun/bin/bun"))`,
		`(subpath "/opt/bun/bin")`,
		`(subpath "/plugins/de\"mo")`,
		`(literal "/repo/package.json")`,
		`(literal "/repo")`,
		`(allow file-read* file-write* (subpath "/private/tmp/rastrata-plugin-1"))`,
		`(allow network-outbound (remote ip "localhost:41234"))`,
	} {
		if !strings.Contains(profile, want) {
			t.Errorf("profile lacks %s:\n%s", want, profile)
		}
	}
	if strings.Count(profile, "network-outbound") != 1 || strings.Count(profile, "process-exec") != 1 || strings.Count(profile, "file-write") != 1 {
		t.Errorf("profile allows more than the plugin needs:\n%s", profile)
	}
}

func TestBwrapArgsGiveThePluginNoNetworkOfItsOwn(t *testing.T) {
	requireUnixPaths(t)
	args := bwrapArgs(pluginSandboxSpec{
		Bun:          "/home/owner/.bun/bin/bun",
		TempDir:      "/tmp/rastrata-plugin-1",
		Relay:        "/usr/local/bin/rastrata",
		EgressSocket: "/tmp/rastrata-plugin-1/egress.sock",
		Readable:     pluginReadable{Roots: []string{"/home/owner/plugins/demo"}, Files: []string{"/home/owner/plugins/package.json"}},
	}, "/home/owner/plugins/demo", "/home/owner/statements/october.csv")
	joined := " " + strings.Join(args, " ") + " "
	for _, want := range []string{
		" --unshare-all ", " --die-with-parent ", " --new-session ",
		" --tmpfs /tmp ",
		" --ro-bind /home/owner/.bun/bin /home/owner/.bun/bin ",
		" --ro-bind /home/owner/plugins/demo /home/owner/plugins/demo ",
		" --ro-bind /home/owner/plugins/package.json /home/owner/plugins/package.json ",
		" --ro-bind /home/owner/statements/october.csv /home/owner/statements/october.csv ",
		" --bind /tmp/rastrata-plugin-1 /tmp/rastrata-plugin-1 ",
		" --ro-bind /usr/local/bin/rastrata /usr/local/bin/rastrata ",
		" --chdir /home/owner/plugins/demo -- /usr/local/bin/rastrata __plugin-sandbox-relay /tmp/rastrata-plugin-1/egress.sock 47830 -- /home/owner/.bun/bin/bun ",
	} {
		if !strings.Contains(joined, want) {
			t.Errorf("bwrap args lack%s: %v", want, args)
		}
	}
	if strings.Contains(joined, "--share-net") || strings.Contains(joined, " /home /home ") {
		t.Errorf("bwrap args give the plugin the network or the home folder: %v", args)
	}
}

func TestPluginAutoInstallsOnlyWithoutNodeModules(t *testing.T) {
	root := t.TempDir()
	if !pluginAutoInstalls(root) {
		t.Skip("the temporary folder is already under a node_modules folder")
	}
	plugin := filepath.Join(root, "a", "plugin")
	if err := os.MkdirAll(plugin, 0o755); err != nil {
		t.Fatal(err)
	}
	if !pluginAutoInstalls(plugin) {
		t.Fatalf("a plugin with no node_modules above it is auto-installed")
	}
	if err := os.MkdirAll(filepath.Join(root, "a", "node_modules"), 0o755); err != nil {
		t.Fatal(err)
	}
	if pluginAutoInstalls(plugin) {
		t.Fatalf("a plugin with node_modules above it is not auto-installed")
	}
}

// requireUnixPaths skips a test of the macOS and Linux sandboxes' settings, which are written with
// Unix paths, on Windows, where there is no sandbox and paths are joined with backslashes.
func requireUnixPaths(t *testing.T) {
	t.Helper()
	if runtime.GOOS == "windows" {
		t.Skip("the sandbox settings are for macOS and Linux")
	}
}
