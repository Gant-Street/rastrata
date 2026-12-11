package cli

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strconv"
	"strings"
	"time"
)

// Local plugins run in a sandbox where the operating system has one:
//
//   - macOS: Seatbelt (sandbox-exec), denying everything by default.
//   - Linux: bubblewrap (bwrap), in new namespaces with no network of their own.
//
// Inside it a plugin can read its own folder, the packages it is built from and the file it was
// given, write only a private temporary folder, and reach the network only through pluginEgress.
// On macOS it can start no other program; on Linux a program it starts is in the same sandbox.
// Elsewhere (Windows, or Linux without a working bubblewrap) plugins run unsandboxed, with their
// requests still going through pluginEgress, and the command says so on every run.
type pluginSandboxKind string

const (
	pluginSandboxNone     pluginSandboxKind = "none"
	pluginSandboxSeatbelt pluginSandboxKind = "seatbelt"
	pluginSandboxBwrap    pluginSandboxKind = "bwrap"
)

// pluginRelayPort is the loopback port, inside the Linux sandbox's own network namespace, where
// this program relays to pluginEgress's Unix socket. The plugin's proxy settings name it.
const pluginRelayPort = 47830

// pluginRelayCommand is how bubblewrap starts this program inside the sandbox as the relay. It is
// not a command anyone types.
const pluginRelayCommand = "__plugin-sandbox-relay"

// RunPluginSandboxRelay runs the relay when this program was started as one, and reports whether
// it was. main calls it first. Inside the Linux sandbox the plugin has a network of its own with
// only loopback in it; the relay listens there and passes each connection to pluginEgress's Unix
// socket, then runs the plugin runner and exits as it does. It runs beside Bun rather than inside
// it, so it keeps working while Bun blocks its own thread, as it does when it installs packages.
//
//	rastrata __plugin-sandbox-relay SOCKET PORT -- PROGRAM ARGS...
func RunPluginSandboxRelay(args []string) (bool, int) {
	if len(args) == 0 || args[0] != pluginRelayCommand {
		return false, 0
	}
	if len(args) < 5 || args[3] != "--" {
		fmt.Fprintln(os.Stderr, "rastrata: the plugin sandbox relay was started without its arguments")
		return true, 2
	}
	socket, port := args[1], args[2]
	listener, err := net.Listen("tcp", "127.0.0.1:"+port)
	if err != nil {
		fmt.Fprintln(os.Stderr, "rastrata: the plugin sandbox relay could not listen: "+err.Error())
		return true, 4
	}
	go func() {
		for {
			conn, err := listener.Accept()
			if err != nil {
				return
			}
			go func() {
				upstream, err := net.Dial("unix", socket)
				if err != nil {
					_ = conn.Close()
					return
				}
				pluginTunnel(conn, upstream)
			}()
		}
	}()
	cmd := exec.Command(args[4], args[5:]...)
	cmd.Stdin, cmd.Stdout, cmd.Stderr = os.Stdin, os.Stdout, os.Stderr
	if err := cmd.Run(); err != nil {
		var exit *exec.ExitError
		if errors.As(err, &exit) {
			if code := exit.ExitCode(); code > 0 {
				return true, code
			}
			return true, 1
		}
		fmt.Fprintln(os.Stderr, "rastrata: the plugin sandbox relay could not start the plugin: "+err.Error())
		return true, 127
	}
	return true, 0
}

// pluginSandboxHook lets tests force a sandbox kind. It is never set outside tests.
var pluginSandboxHook func() (pluginSandboxKind, string, string)

// choosePluginSandbox picks the sandbox for this computer: the kind, the path of its program, and,
// when there is none, a note for the owner saying so and why.
func choosePluginSandbox(ctx context.Context) (pluginSandboxKind, string, string) {
	if pluginSandboxHook != nil {
		return pluginSandboxHook()
	}
	switch runtime.GOOS {
	case "darwin":
		path, err := exec.LookPath("sandbox-exec")
		if err != nil {
			return pluginSandboxNone, "", "The plugin ran without a sandbox, because macOS's sandbox-exec was not found. Without one, a plugin can read your files and reach any address."
		}
		return pluginSandboxSeatbelt, path, ""
	case "linux":
		path, err := exec.LookPath("bwrap")
		if err != nil {
			return pluginSandboxNone, "", "The plugin ran without a sandbox, because bubblewrap is not installed. Without one, a plugin can read your files and reach any address. Install bubblewrap (the bwrap command) to run plugins in a sandbox."
		}
		probe, cancel := context.WithTimeout(ctx, 10*time.Second)
		defer cancel()
		truePath, err := exec.LookPath("true")
		if err != nil {
			truePath = "/bin/true"
		}
		cmd := exec.CommandContext(probe, path, "--unshare-all", "--die-with-parent", "--ro-bind", "/", "/", "--", truePath)
		if out, err := cmd.CombinedOutput(); err != nil {
			reason := strings.TrimSpace(string(out))
			if reason == "" {
				reason = err.Error()
			}
			return pluginSandboxNone, "", "The plugin ran without a sandbox, because bubblewrap could not start one here (" + reason + "). Without one, a plugin can read your files and reach any address."
		}
		return pluginSandboxBwrap, path, ""
	default:
		return pluginSandboxNone, "", "The plugin ran without a sandbox, because Rastrata has none on " + pluginOSName(runtime.GOOS) + " yet. Without one, a plugin can read your files and reach any address."
	}
}

func pluginOSName(goos string) string {
	if goos == "windows" {
		return "Windows"
	}
	return goos
}

// pluginAutoInstallRegistry is where Bun fetches packages on the fly for a plugin whose packages
// are not installed.
const pluginAutoInstallRegistry = "registry.npmjs.org"

// pluginAutoInstalls reports whether Bun will install the plugin's packages as it runs, which it
// does when there is no node_modules folder in the plugin's folder or any folder above it. The
// sandbox then also lets it reach the npm registry, so a plugin nobody ran `bun install` for still
// runs as it always has; Bun's download cache is in the sandbox's own temporary folder.
func pluginAutoInstalls(dir string) bool {
	real, err := filepath.EvalSymlinks(dir)
	if err != nil {
		return false
	}
	for folder := real; ; folder = filepath.Dir(folder) {
		if info, err := os.Stat(filepath.Join(folder, "node_modules")); err == nil && info.IsDir() {
			return false
		}
		if folder == filepath.Dir(folder) {
			return true
		}
	}
}

// pluginReadable is what a sandboxed plugin may read besides its private temporary folder.
type pluginReadable struct {
	// Roots are folders readable with everything in them.
	Roots []string
	// Files are single files readable on their own.
	Files []string
	// Listable are the folders above those, whose names Bun lists to find node_modules (macOS
	// only; inside bubblewrap they hold only what is mounted). Their files stay unreadable.
	Listable []string
	// Aliases are linked packages as [real folder, path the link names] where the two differ, as
	// with `bun link`, whose links go through ~/.bun/install/global. Seatbelt follows such links to
	// the real folder; inside bubblewrap the path the link names must exist, so it is mounted too.
	Aliases [][2]string
}

const pluginReadableRootLimit = 64

// pluginReadablePaths works out what a plugin in dir needs to read to run as it does without a
// sandbox, as real paths:
//
//   - its own folder;
//   - each node_modules folder above it, which Bun searches for packages;
//   - each package linked into those folders from elsewhere (a workspace, or `bun link`), but only
//     when the link points at a folder holding the package of that name, so a link a plugin plants
//     to some other folder stays unreadable;
//   - package.json, bunfig.toml and tsconfig.json above those folders, which Bun reads, and the
//     tsconfig files they extend, when those are named tsconfig*.json;
//   - the list of names in each folder above them, which Bun reads to find node_modules.
func pluginReadablePaths(dir string) pluginReadable {
	var readable pluginReadable
	seenRoot := map[string]bool{}
	seenFile := map[string]bool{}
	seenListable := map[string]bool{}
	covered := func(path string) bool {
		for _, root := range readable.Roots {
			if path == root || strings.HasPrefix(path, root+string(filepath.Separator)) {
				return true
			}
		}
		return false
	}
	addRoot := func(path string) bool {
		if seenRoot[path] || covered(path) || len(readable.Roots) >= pluginReadableRootLimit {
			return false
		}
		seenRoot[path] = true
		readable.Roots = append(readable.Roots, path)
		return true
	}
	addFile := func(path string) {
		if seenFile[path] || covered(path) {
			return
		}
		if info, err := os.Stat(path); err != nil || !info.Mode().IsRegular() {
			return
		}
		seenFile[path] = true
		readable.Files = append(readable.Files, path)
	}

	start, err := filepath.EvalSymlinks(dir)
	if err != nil {
		return readable
	}
	addRoot(start)
	queue := []string{start}
	for len(queue) > 0 {
		pkg := queue[0]
		queue = queue[1:]
		for _, tsconfig := range pluginTSConfigChain(filepath.Join(pkg, "tsconfig.json")) {
			addFile(tsconfig)
		}
		moduleDirs := []string{filepath.Join(pkg, "node_modules")}
		for ancestor := filepath.Dir(pkg); ; ancestor = filepath.Dir(ancestor) {
			if !seenListable[ancestor] {
				seenListable[ancestor] = true
				readable.Listable = append(readable.Listable, ancestor)
			}
			moduleDirs = append(moduleDirs, filepath.Join(ancestor, "node_modules"))
			addFile(filepath.Join(ancestor, "package.json"))
			addFile(filepath.Join(ancestor, "bunfig.toml"))
			for _, tsconfig := range pluginTSConfigChain(filepath.Join(ancestor, "tsconfig.json")) {
				addFile(tsconfig)
			}
			if ancestor == filepath.Dir(ancestor) {
				break
			}
		}
		for _, modules := range moduleDirs {
			real, err := filepath.EvalSymlinks(modules)
			if err != nil {
				continue
			}
			if info, err := os.Stat(real); err != nil || !info.IsDir() {
				continue
			}
			addRoot(real)
			for _, linked := range pluginLinkedPackages(real) {
				if addRoot(linked.real) {
					queue = append(queue, linked.real)
				}
				if linked.named != linked.real && !seenRoot[linked.named] {
					seenRoot[linked.named] = true
					readable.Aliases = append(readable.Aliases, [2]string{linked.real, linked.named})
				}
			}
		}
	}
	return readable
}

type pluginLinkedPackage struct {
	real  string // the package's real folder
	named string // the absolute path the link names
}

// pluginLinkedPackages lists packages linked into a node_modules folder from outside it, keeping
// only links that point at the package they are named for.
func pluginLinkedPackages(modules string) []pluginLinkedPackage {
	var linked []pluginLinkedPackage
	entries, err := os.ReadDir(modules)
	if err != nil {
		return nil
	}
	consider := func(name, path string) {
		info, err := os.Lstat(path)
		if err != nil || info.Mode()&os.ModeSymlink == 0 {
			return
		}
		target, err := filepath.EvalSymlinks(path)
		if err != nil || strings.HasPrefix(target, modules+string(filepath.Separator)) {
			return
		}
		named, err := os.Readlink(path)
		if err != nil {
			return
		}
		if !filepath.IsAbs(named) {
			named = filepath.Join(filepath.Dir(path), named)
		}
		raw, err := os.ReadFile(filepath.Join(target, "package.json"))
		if err != nil {
			return
		}
		var manifest struct {
			Name string `json:"name"`
		}
		if json.Unmarshal(raw, &manifest) != nil || manifest.Name != name {
			return
		}
		linked = append(linked, pluginLinkedPackage{real: target, named: filepath.Clean(named)})
	}
	for _, entry := range entries {
		name := entry.Name()
		if strings.HasPrefix(name, ".") {
			continue
		}
		if strings.HasPrefix(name, "@") {
			scoped, err := os.ReadDir(filepath.Join(modules, name))
			if err != nil {
				continue
			}
			for _, inner := range scoped {
				consider(name+"/"+inner.Name(), filepath.Join(modules, name, inner.Name()))
			}
			continue
		}
		consider(name, filepath.Join(modules, name))
	}
	return linked
}

var pluginTSConfigExtends = regexp.MustCompile(`"extends"\s*:\s*(\[[^\]]*\]|"[^"]*")`)
var pluginTSConfigString = regexp.MustCompile(`"([^"]*)"`)

// pluginTSConfigChain lists a tsconfig file and the relative tsconfig*.json files it extends, as
// real paths, when the first exists.
func pluginTSConfigChain(path string) []string {
	var chain []string
	for depth := 0; depth < 8; depth++ {
		real, err := filepath.EvalSymlinks(path)
		if err != nil {
			return chain
		}
		base := filepath.Base(real)
		if !strings.HasPrefix(base, "tsconfig") || !strings.HasSuffix(base, ".json") {
			return chain
		}
		chain = append(chain, real)
		raw, err := os.ReadFile(real)
		if err != nil {
			return chain
		}
		match := pluginTSConfigExtends.FindSubmatch(raw)
		if match == nil {
			return chain
		}
		// Follow the first relative parent; Bun merges them in order and the rest are rare.
		next := ""
		for _, value := range pluginTSConfigString.FindAllSubmatch(match[1], -1) {
			candidate := string(value[1])
			if strings.HasPrefix(candidate, "./") || strings.HasPrefix(candidate, "../") {
				next = candidate
				break
			}
		}
		if next == "" {
			return chain
		}
		if !strings.HasSuffix(next, ".json") {
			next += ".json"
		}
		path = filepath.Join(filepath.Dir(real), next)
	}
	return chain
}

// pluginSandboxSpec is one sandboxed run.
type pluginSandboxSpec struct {
	Bun       string // the real path of the bun program
	Dir       string // the plugin's folder, as given
	InputFile string // the input file, as given, or ""
	TempDir   string // a private folder the plugin may write, as a real path
	Readable  pluginReadable
	// EgressPort is pluginEgress's loopback port (Seatbelt); EgressSocket its Unix socket (bwrap).
	EgressPort   int
	EgressSocket string
	// Relay is the real path of this program, which bubblewrap runs as the relay (bwrap only).
	Relay string
}

// seatbeltQuote writes a path as a Seatbelt string.
func seatbeltQuote(path string) string {
	return `"` + strings.NewReplacer(`\`, `\\`, `"`, `\"`).Replace(path) + `"`
}

// seatbeltProfile is the macOS policy for one run. It starts from deny-everything and Apple's base
// profile for command-line programs (system libraries, time zones, and the system services every
// program needs), then allows only what the plugin needs.
func seatbeltProfile(spec pluginSandboxSpec) string {
	var b strings.Builder
	b.WriteString("(version 1)\n(deny default)\n(import \"bsd.sb\")\n")
	fmt.Fprintf(&b, "(allow process-exec (literal %s))\n", seatbeltQuote(spec.Bun))
	b.WriteString("(allow file-read*\n")
	fmt.Fprintf(&b, "  (subpath %s)\n", seatbeltQuote(filepath.Dir(spec.Bun)))
	for _, root := range spec.Readable.Roots {
		fmt.Fprintf(&b, "  (subpath %s)\n", seatbeltQuote(root))
	}
	for _, file := range spec.Readable.Files {
		fmt.Fprintf(&b, "  (literal %s)\n", seatbeltQuote(file))
	}
	for _, folder := range spec.Readable.Listable {
		fmt.Fprintf(&b, "  (literal %s)\n", seatbeltQuote(folder))
	}
	if spec.InputFile != "" {
		if real, err := filepath.EvalSymlinks(spec.InputFile); err == nil {
			fmt.Fprintf(&b, "  (literal %s)\n", seatbeltQuote(real))
		}
	}
	b.WriteString(")\n")
	fmt.Fprintf(&b, "(allow file-read* file-write* (subpath %s))\n", seatbeltQuote(spec.TempDir))
	fmt.Fprintf(&b, "(allow network-outbound (remote ip \"localhost:%d\"))\n", spec.EgressPort)
	return b.String()
}

// bwrapArgs are bubblewrap's arguments for one run, up to and including the program to run: this
// program as the relay, then Bun. The plugin sees the system's programs and libraries read-only,
// its readable paths at their real locations, a private /tmp, and a network namespace with nothing
// in it but loopback, where the relay listens.
func bwrapArgs(spec pluginSandboxSpec, dir, inputFile string) []string {
	args := []string{"--unshare-all", "--die-with-parent", "--new-session"}
	for _, top := range []string{"/usr", "/bin", "/sbin", "/lib", "/lib32", "/lib64", "/libx32", "/etc", "/nix/store"} {
		info, err := os.Lstat(top)
		if err != nil {
			continue
		}
		if info.Mode()&os.ModeSymlink != 0 {
			if target, err := os.Readlink(top); err == nil {
				args = append(args, "--symlink", target, top)
			}
			continue
		}
		args = append(args, "--ro-bind", top, top)
	}
	args = append(args, "--proc", "/proc", "--dev", "/dev", "--tmpfs", "/tmp")
	bunDir := filepath.Dir(spec.Bun)
	args = append(args, "--ro-bind", bunDir, bunDir)
	for _, root := range spec.Readable.Roots {
		args = append(args, "--ro-bind", root, root)
	}
	for _, file := range spec.Readable.Files {
		args = append(args, "--ro-bind", file, file)
	}
	for _, alias := range spec.Readable.Aliases {
		args = append(args, "--ro-bind", alias[0], alias[1])
	}
	if inputFile != "" {
		args = append(args, "--ro-bind", inputFile, inputFile)
	}
	args = append(args, "--ro-bind", spec.Relay, spec.Relay)
	args = append(args, "--bind", spec.TempDir, spec.TempDir, "--chdir", dir, "--",
		spec.Relay, pluginRelayCommand, spec.EgressSocket, strconv.Itoa(pluginRelayPort), "--", spec.Bun)
	return args
}

// pluginSandboxCommand builds the command that runs the plugin runner in the chosen sandbox, and
// the paths the runner should be given for the plugin's folder and input file.
func pluginSandboxCommand(ctx context.Context, kind pluginSandboxKind, program string, spec pluginSandboxSpec, runnerJS string) (cmd *exec.Cmd, dir, inputFile string) {
	switch kind {
	case pluginSandboxSeatbelt:
		cmd = exec.CommandContext(ctx, program, "-p", seatbeltProfile(spec), spec.Bun, "-e", runnerJS)
		cmd.Dir = spec.Dir
		return cmd, spec.Dir, spec.InputFile
	case pluginSandboxBwrap:
		// Inside the sandbox only real paths exist.
		dir, _ = filepath.EvalSymlinks(spec.Dir)
		if spec.InputFile != "" {
			inputFile, _ = filepath.EvalSymlinks(spec.InputFile)
		}
		args := append(bwrapArgs(spec, dir, inputFile), "-e", runnerJS)
		cmd = exec.CommandContext(ctx, program, args...)
		cmd.Dir = dir
		return cmd, dir, inputFile
	default:
		cmd = exec.CommandContext(ctx, spec.Bun, "-e", runnerJS)
		cmd.Dir = spec.Dir
		return cmd, spec.Dir, spec.InputFile
	}
}

// pluginProxyEnv points the plugin's HTTPS requests at the proxy.
func pluginProxyEnv(proxy string) []string {
	return []string{
		"HTTPS_PROXY=" + proxy,
		"https_proxy=" + proxy,
		"NO_PROXY=127.0.0.1,localhost",
		"no_proxy=127.0.0.1,localhost",
	}
}

func pluginLoopbackURL(port int) string {
	return "http://127.0.0.1:" + strconv.Itoa(port)
}
