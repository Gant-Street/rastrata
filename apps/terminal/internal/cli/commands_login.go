package cli

import (
	"context"
	"fmt"
	"io"
	"net/url"
	"os"
	"os/exec"
	"runtime"
	"strconv"
	"strings"
	"time"

	"charm.land/bubbles/v2/spinner"

	"github.com/Gant-Street/rastrata/apps/terminal/internal/agentkit"
	"github.com/Gant-Street/rastrata/apps/terminal/internal/api"
)

// Browser sign-in with OAuth 2.1 + PKCE over an ephemeral loopback callback.
//
//	rastrata login [--alias SLUG] [--name TEXT] [--agent claude|codex|opencode|all|none] [--dir PATH] [--no-browser]
//
// Opens the hosted sign-in and approval page in the default browser, receives the single-use code on
// 127.0.0.1:<port>/callback, exchanges it with the PKCE verifier at POST /auth/cli/token for a long-lived
// agent key, stores it in the private connections file, checks it against the book, and writes the
// bookkeeping instructions into the folder — identical to `rastrata connect CODE`, without copying a code.
func init() {
	Register(Command{
		Name:    "login",
		Offline: true,
		Summary: "Sign in through your browser and connect this folder: login [--alias SLUG] [--name TEXT] [--agent claude|codex|opencode|all|none] [--dir PATH] [--no-browser]",
		Run:     runLogin,
	})
}

// loginTimeout bounds how long `rastrata login` waits for the browser callback. Replaced in tests.
var loginTimeout = 5 * time.Minute

// openBrowser launches a URL in the user's browser. Replaced in tests.
var openBrowser = launchBrowser

func launchBrowser(targetURL string) error {
	parsed, err := url.Parse(targetURL)
	if err != nil || (parsed.Scheme != "https" && parsed.Scheme != "http") {
		return fmt.Errorf("invalid browser URL")
	}
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "darwin":
		cmd = exec.Command("open", targetURL)
	case "windows":
		cmd = exec.Command("rundll32", "url.dll,FileProtocolHandler", targetURL)
	default:
		cmd = exec.Command("xdg-open", targetURL)
	}
	return cmd.Start()
}

func runLogin(r Runner, ctx context.Context, o Options, _ *api.Client) int {
	const usage = "login [--alias SLUG] [--name TEXT] [--agent claude|codex|opencode|all|none] [--dir PATH] [--no-browser]"
	if len(o.Args) != 1 {
		return agentUsage(r, o, "login takes options only", usage)
	}
	if problem := agentFlagProblem(
		o,
		[]string{"alias", "name", "agent", "dir", "no-browser"},
		[]string{"alias", "name", "agent", "dir"},
	); problem != "" {
		return agentUsage(r, o, problem, usage)
	}
	noBrowser := false
	if raw, given := o.Flags["no-browser"]; given {
		switch strings.ToLower(raw) {
		case "true", "yes", "1":
			noBrowser = true
		case "false", "no", "0":
			noBrowser = false
		default:
			return agentUsage(r, o, "--no-browser takes no value (or true/false)", usage)
		}
	}
	for name, value := range o.Flags {
		if api.LooksLikeToken(value) || api.IsAgentKey(value) {
			return agentUsage(r, o, "--"+name+" looks like a credential; login signs you in through your browser and never takes a token", usage)
		}
	}

	var agents []agentkit.Agent
	switch chosen := o.Flags["agent"]; chosen {
	case "", "none":
		// Agent instructions are opt-in on login so bare `rastrata login` never writes files in CWD.
	case "all":
		agents = agentkit.Agents
	default:
		var err error
		if agents, err = parseAgents(chosen); err != nil {
			return agentUsage(r, o, strings.Replace(err.Error(), "or all", "all or none", 1), usage)
		}
	}

	name := o.Flags["name"]
	if name == "" {
		name = defaultAgentName()
	}

	folder := o.Flags["dir"]
	if folder == "" {
		folder = "."
	}
	folder, err := realFolder(folder)
	if err != nil {
		return agentUsage(r, o, err.Error(), usage)
	}
	if info, err := os.Stat(folder); err != nil || !info.IsDir() {
		return agentUsage(r, o, folder+" is not a folder; run this from the folder your agent works in, or choose one with --dir", usage)
	}

	alias := strings.TrimSpace(o.Flags["alias"])
	if alias != "" {
		cleaned := api.SlugifyWorkspace(alias)
		if cleaned == "" {
			return agentUsage(r, o, "--alias must contain letters or digits", usage)
		}
		alias = cleaned
	}

	endpoint := hostedEndpoint
	if o.EndpointGiven {
		endpoint = o.Endpoint
	}
	client, err := api.New(endpoint, o.BookID, o.Directory)
	if err != nil {
		return r.localError(o, "usage_error", err.Error(), 2)
	}

	// Verify connections.json can be read and written before launching the browser.
	connections, err := api.LoadConnections(os.Getenv)
	if err == nil {
		err = api.SaveConnections(os.Getenv, connections)
	}
	if err != nil {
		return r.localError(o, "connections_unavailable", err.Error(), 4)
	}

	pkce, err := api.NewPKCEChallenge()
	if err != nil {
		return r.localError(o, "login_failed", "Could not generate sign-in challenge: "+err.Error(), 4)
	}
	callback, err := api.StartLoopbackCallback(pkce.State, o.BookID)
	if err != nil {
		return r.localError(o, "login_failed", err.Error(), 4)
	}
	authorizeURL := api.CLIAuthorizeURL(client.Endpoint, callback.RedirectURI, pkce)

	waitLabel := "Waiting for browser confirmation..."
	if noBrowser {
		fmt.Fprintf(r.Diagnostics, "Open this link to sign in:\n  %s\n", authorizeURL)
	} else if launchErr := openBrowser(authorizeURL); launchErr != nil {
		fmt.Fprintf(r.Diagnostics, "Could not open your browser automatically. Open this link to sign in:\n  %s\n", authorizeURL)
	} else {
		waitLabel = "Opening browser to sign in..."
	}

	stopSpinner := startWaitSpinner(r.Diagnostics, o, waitLabel)
	waitCtx, cancelWait := context.WithTimeout(ctx, loginTimeout)
	code, err := callback.Wait(waitCtx)
	cancelWait()
	stopSpinner()
	if err != nil {
		return r.result(o, api.Response{}, err, "")
	}

	asking, cancelExchange := context.WithTimeout(ctx, connectTimeout)
	made, err := client.ExchangeCLIToken(asking, api.CLITokenInput{
		Code:         code,
		CodeVerifier: pkce.Verifier,
		RedirectURI:  callback.RedirectURI,
		ClientID:     api.CLIClientID(client.Endpoint),
		Name:         name,
	})
	cancelExchange()
	if err != nil {
		return r.result(o, api.Response{}, err, "")
	}

	result := connectResult{Directory: folder, Files: []agentkit.File{}, Notes: []string{}, Permissions: []string{}}
	connection := api.Connection{Directory: folder, Alias: alias, ConnectedAt: time.Now().UTC().Format(time.RFC3339)}
	applyConnectedAgent(&connection, &result, client.Endpoint, made, alias)

	if err := api.SaveConnections(os.Getenv, api.PutConnection(connections, connection)); err != nil {
		return r.localError(o, "connections_unavailable", err.Error()+". The agent was connected but its credential could not be kept: disconnect "+strconv.Quote(connection.Name)+" in your business's agent settings, then run rastrata login again.", 4)
	}
	return finalizeConnection(r, ctx, o, connection, result, folder, agents)
}

// startWaitSpinner shows a MiniDot spinner on an interactive TTY diagnostic stream while waiting,
// clearing the line cleanly when the returned stop func is called. When stderr is piped, it writes
// one static status line instead.
func startWaitSpinner(w io.Writer, o Options, label string) func() {
	if w == nil || o.Quiet {
		return func() {}
	}
	if !isTerminal(w) {
		fmt.Fprintln(w, label)
		return func() {}
	}
	frames := spinner.MiniDot.Frames
	done := make(chan struct{})
	stopped := make(chan struct{})
	go func() {
		defer close(stopped)
		ticker := time.NewTicker(100 * time.Millisecond)
		defer ticker.Stop()
		idx := 0
		fmt.Fprintf(w, "\r%s %s", frames[idx], label)
		for {
			select {
			case <-done:
				fmt.Fprintf(w, "\r%s\r", strings.Repeat(" ", len(label)+4))
				return
			case <-ticker.C:
				idx = (idx + 1) % len(frames)
				fmt.Fprintf(w, "\r%s %s", frames[idx], label)
			}
		}
	}()
	return func() {
		close(done)
		<-stopped
	}
}
