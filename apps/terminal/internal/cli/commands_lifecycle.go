package cli

import (
	"archive/tar"
	"archive/zip"
	"bufio"
	"bytes"
	"compress/gzip"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/Gant-Street/rastrata/apps/terminal/internal/api"
	"github.com/Gant-Street/rastrata/apps/terminal/internal/buildinfo"
	"github.com/charmbracelet/x/ansi"
)

const (
	defaultReleaseManifestURL = "https://rastrata.com/release.json"
	releaseURLVariable        = "RASTRATA_RELEASE_URL"
	noUpdateNotifierVariable  = "RASTRATA_NO_UPDATE_NOTIFIER"
	maxArchiveBytes           = 64 * 1024 * 1024 // 64 MiB hard cap
	updateCheckTTL            = 24 * time.Hour
)

// Test seams for deterministic cross-platform lifecycle testing.
var (
	lifecycleExecutable = func() (string, error) {
		exe, err := os.Executable()
		if err != nil {
			return "", err
		}
		if resolved, err := filepath.EvalSymlinks(exe); err == nil {
			return resolved, nil
		}
		return exe, nil
	}
	lifecyclePlatform = func() string {
		return runtime.GOOS + "-" + runtime.GOARCH
	}
	lifecycleHTTPClient = func(timeout time.Duration) *http.Client {
		return &http.Client{Timeout: timeout}
	}
	lifecycleLookPath = exec.LookPath
)

type releaseManifest struct {
	Version string            `json:"version"`
	Date    string            `json:"date"`
	CLI     []releaseArtifact `json:"cli"`
}

type releaseArtifact struct {
	Platform string `json:"platform"`
	Name     string `json:"name"`
	URL      string `json:"url"`
	SHA256   string `json:"sha256"`
	Bytes    int64  `json:"bytes"`
}

type hostedUpdateResult struct {
	Current         string `json:"current"`
	Latest          string `json:"latest"`
	Platform        string `json:"platform"`
	UpToDate        bool   `json:"upToDate"`
	UpdateAvailable bool   `json:"updateAvailable"`
	Updated         bool   `json:"updated"`
	CheckedOnly     bool   `json:"checkedOnly,omitempty"`
	Location        string `json:"location,omitempty"`
	ReleaseDate     string `json:"releaseDate,omitempty"`
}

type hostedDoctorCheck struct {
	ID     string `json:"id"`
	Status string `json:"status"` // "pass", "warn", "fail"
	Title  string `json:"title"`
	Detail string `json:"detail"`
	Fix    string `json:"fix,omitempty"`
}

type hostedDoctorReport struct {
	Version  string              `json:"version"`
	Platform string              `json:"platform"`
	Healthy  bool                `json:"healthy"`
	Checks   []hostedDoctorCheck `json:"checks"`
}

type hostedUninstallResult struct {
	Removed          []string `json:"removed"`
	Kept             []string `json:"kept,omitempty"`
	DryRun           bool     `json:"dryRun"`
	Purged           bool     `json:"purged"`
	ExecutablePath   string   `json:"executablePath"`
	ConnectionsExist bool     `json:"connectionsExist,omitempty"`
}

type updateCheckCache struct {
	CheckedAt     time.Time `json:"checkedAt"`
	LatestVersion string    `json:"latestVersion"`
}

func init() {
	Register(Command{
		Name:    "upgrade",
		Offline: true,
		Summary: "Update the rastrata CLI to the latest release [--check] [--force]",
		Run:     runUpgradeAlias,
	})
}

func runUpgradeAlias(r Runner, ctx context.Context, o Options, client *api.Client) int {
	if !buildinfo.CommandLineOnly() && o.Flags["from"] != "" {
		return runUpdate(r, ctx, o, client)
	}
	return runHostedUpdate(r, ctx, o)
}

func releaseManifestURL() (rawURL string, allowLoopback bool) {
	if custom := strings.TrimSpace(os.Getenv(releaseURLVariable)); custom != "" {
		return custom, true
	}
	return defaultReleaseManifestURL, false
}

func validateDownloadURL(raw string, allowLoopback bool) error {
	parsed, err := url.Parse(strings.TrimSpace(raw))
	if err != nil {
		return fmt.Errorf("invalid release download URL: %w", err)
	}
	host := strings.ToLower(parsed.Hostname())
	isLoopback := host == "127.0.0.1" || host == "localhost" || host == "::1"
	if parsed.Scheme == "https" && (host == "rastrata.com" || host == "www.rastrata.com" || (allowLoopback && isLoopback)) {
		return nil
	}
	if parsed.Scheme == "http" && allowLoopback && isLoopback {
		return nil
	}
	return fmt.Errorf("refusing untrusted release URL %q (expected https://rastrata.com/...)", raw)
}

// compareSemver compares two dot-separated version strings (e.g. "0.4.1" vs "0.4.10").
// Returns -1 if a < b, 0 if a == b, +1 if a > b. Non-numeric dev versions sort below releases.
func compareSemver(a, b string) int {
	pa, okA := parseSemverParts(a)
	pb, okB := parseSemverParts(b)
	if !okA && !okB {
		return strings.Compare(strings.TrimSpace(a), strings.TrimSpace(b))
	}
	if !okA {
		return -1
	}
	if !okB {
		return 1
	}
	for i := 0; i < 3; i++ {
		if pa[i] < pb[i] {
			return -1
		}
		if pa[i] > pb[i] {
			return 1
		}
	}
	return 0
}

func parseSemverParts(raw string) ([3]int, bool) {
	s := strings.TrimPrefix(strings.TrimSpace(raw), "v")
	if idx := strings.IndexAny(s, "-+"); idx >= 0 {
		s = s[:idx]
	}
	fields := strings.Split(s, ".")
	if len(fields) < 2 || len(fields) > 3 {
		return [3]int{}, false
	}
	var out [3]int
	for i, f := range fields {
		n, err := strconv.Atoi(f)
		if err != nil || n < 0 {
			return [3]int{}, false
		}
		out[i] = n
	}
	return out, true
}

func packageManagerHint(exePath string) (manager, updateCmd, uninstallCmd string) {
	lower := filepath.ToSlash(strings.ToLower(exePath))
	switch {
	case strings.Contains(lower, "/homebrew/cellar/") || strings.Contains(lower, "/usr/local/cellar/"):
		return "Homebrew", "brew upgrade rastrata", "brew uninstall rastrata"
	case strings.Contains(lower, "/nix/store/"):
		return "Nix", "update rastrata through your Nix flake or profile", "remove rastrata from your Nix profile"
	case strings.Contains(lower, "/scoop/apps/"):
		return "Scoop", "scoop update rastrata", "scoop uninstall rastrata"
	}
	return "", "", ""
}

func fetchReleaseManifest(ctx context.Context) (releaseManifest, error) {
	manifestURL, allowLoopback := releaseManifestURL()
	if err := validateDownloadURL(manifestURL, allowLoopback); err != nil {
		return releaseManifest{}, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, manifestURL, nil)
	if err != nil {
		return releaseManifest{}, err
	}
	req.Header.Set("Accept", "application/json")
	req.Header.Set("User-Agent", "rastrata/"+buildinfo.Version+" ("+lifecyclePlatform()+")")
	resp, err := lifecycleHTTPClient(10 * time.Second).Do(req)
	if err != nil {
		return releaseManifest{}, fmt.Errorf("could not check for updates at %s: %w", manifestURL, err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return releaseManifest{}, fmt.Errorf("release server returned HTTP %d", resp.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, 256*1024))
	if err != nil {
		return releaseManifest{}, err
	}
	var manifest releaseManifest
	if err := json.Unmarshal(body, &manifest); err != nil {
		return releaseManifest{}, fmt.Errorf("invalid release manifest: %w", err)
	}
	if strings.TrimSpace(manifest.Version) == "" || len(manifest.CLI) == 0 {
		return releaseManifest{}, errors.New("release manifest contains no CLI packages")
	}
	return manifest, nil
}

func findPlatformArtifact(manifest releaseManifest, platform string) (releaseArtifact, bool) {
	for _, item := range manifest.CLI {
		if item.Platform == platform {
			return item, true
		}
	}
	return releaseArtifact{}, false
}

// extractBinaryFromArchive unpacks bin/rastrata (or bin/rastrata.exe) and verifies it against
// the archive's SHA256SUMS file before returning its bytes.
func extractBinaryFromArchive(archiveBytes []byte, archiveName string) ([]byte, error) {
	var binBytes []byte
	var binRelPath string
	var sumsBytes []byte

	isZip := strings.HasSuffix(strings.ToLower(archiveName), ".zip")
	if isZip {
		zr, err := zip.NewReader(bytes.NewReader(archiveBytes), int64(len(archiveBytes)))
		if err != nil {
			return nil, fmt.Errorf("corrupt zip archive: %w", err)
		}
		for _, f := range zr.File {
			if f.FileInfo().IsDir() {
				continue
			}
			rel := stripArchiveTopDir(f.Name)
			switch rel {
			case "bin/rastrata", "bin/rastrata.exe":
				rc, err := f.Open()
				if err != nil {
					return nil, err
				}
				data, err := io.ReadAll(io.LimitReader(rc, maxArchiveBytes))
				_ = rc.Close()
				if err != nil {
					return nil, err
				}
				binBytes = data
				binRelPath = rel
			case "SHA256SUMS":
				rc, err := f.Open()
				if err != nil {
					return nil, err
				}
				data, err := io.ReadAll(io.LimitReader(rc, 64*1024))
				_ = rc.Close()
				if err != nil {
					return nil, err
				}
				sumsBytes = data
			}
		}
	} else {
		gr, err := gzip.NewReader(bytes.NewReader(archiveBytes))
		if err != nil {
			return nil, fmt.Errorf("corrupt tar.gz archive: %w", err)
		}
		defer gr.Close()
		tr := tar.NewReader(gr)
		for {
			hdr, err := tr.Next()
			if errors.Is(err, io.EOF) {
				break
			}
			if err != nil {
				return nil, fmt.Errorf("corrupt tar stream: %w", err)
			}
			if hdr.Typeflag != tar.TypeReg {
				continue
			}
			rel := stripArchiveTopDir(hdr.Name)
			switch rel {
			case "bin/rastrata", "bin/rastrata.exe":
				data, err := io.ReadAll(io.LimitReader(tr, maxArchiveBytes))
				if err != nil {
					return nil, err
				}
				binBytes = data
				binRelPath = rel
			case "SHA256SUMS":
				data, err := io.ReadAll(io.LimitReader(tr, 64*1024))
				if err != nil {
					return nil, err
				}
				sumsBytes = data
			}
		}
	}

	if len(binBytes) == 0 {
		return nil, errors.New("downloaded archive does not contain the rastrata binary")
	}
	if len(sumsBytes) > 0 {
		expected, ok := lookupSHA256Sum(string(sumsBytes), binRelPath)
		if !ok {
			return nil, fmt.Errorf("archive SHA256SUMS does not list %s", binRelPath)
		}
		sum := sha256.Sum256(binBytes)
		actual := hex.EncodeToString(sum[:])
		if !strings.EqualFold(actual, expected) {
			return nil, fmt.Errorf("binary checksum mismatch inside archive (expected %s, got %s)", expected, actual)
		}
	}
	return binBytes, nil
}

func stripArchiveTopDir(name string) string {
	clean := path.Clean(strings.ReplaceAll(name, "\\", "/"))
	clean = strings.TrimPrefix(clean, "./")
	if _, rest, ok := strings.Cut(clean, "/"); ok {
		return rest
	}
	return clean
}

func lookupSHA256Sum(sumsText, relPath string) (string, bool) {
	for _, line := range strings.Split(sumsText, "\n") {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		fields := strings.Fields(line)
		if len(fields) >= 2 && fields[1] == relPath {
			return fields[0], true
		}
	}
	return "", false
}

// ---- hosted update --------------------------------------------------------------------------

func runHostedUpdate(r Runner, ctx context.Context, o Options) int {
	const usage = "update [--check] [--force]"
	if len(o.Args) != 1 {
		return agentUsage(r, o, "update takes options only", usage)
	}
	if problem := flagProblem(o, []string{"check", "dry-run", "force"}, nil, "check", "dry-run", "force"); problem != "" {
		return agentUsage(r, o, problem, usage)
	}
	checkOnly := o.Flags["check"] == "true" || o.Flags["dry-run"] == "true"
	force := o.Flags["force"] == "true"
	platform := lifecyclePlatform()
	current := buildinfo.Version

	manifest, err := fetchReleaseManifest(ctx)
	if err != nil {
		return r.localError(o, "update_check_failed", err.Error(), 4)
	}
	writeUpdateCheckCache(manifest.Version)

	cmp := compareSemver(current, manifest.Version)
	upToDate := cmp >= 0
	updateAvailable := cmp < 0

	if checkOnly || (upToDate && !force) {
		res := hostedUpdateResult{
			Current:         current,
			Latest:          manifest.Version,
			Platform:        platform,
			UpToDate:        upToDate,
			UpdateAvailable: updateAvailable,
			Updated:         false,
			CheckedOnly:     checkOnly,
			ReleaseDate:     manifest.Date,
		}
		return agentJSON(r, o, res)
	}

	artifact, ok := findPlatformArtifact(manifest, platform)
	if !ok {
		return r.localError(o, "unsupported_platform", fmt.Sprintf("No published binary for %s in release %s.", platform, manifest.Version), 3)
	}
	_, allowLoopback := releaseManifestURL()
	if err := validateDownloadURL(artifact.URL, allowLoopback); err != nil {
		return r.localError(o, "untrusted_release_url", err.Error(), 3)
	}

	exePath, err := lifecycleExecutable()
	if err != nil {
		return r.localError(o, "executable_unavailable", "Could not locate the running rastrata binary: "+err.Error(), 4)
	}
	if mgr, upgradeCmd, _ := packageManagerHint(exePath); mgr != "" {
		return r.localError(o, "managed_installation", fmt.Sprintf("rastrata is managed by %s (%s). Update it with: %s", mgr, exePath, upgradeCmd), 3)
	}

	// Verify target directory is writable BEFORE downloading multi-megabyte archive.
	targetDir := filepath.Dir(exePath)
	probeFile, err := os.CreateTemp(targetDir, ".rastrata-update-*")
	if err != nil {
		return r.localError(o, "permission_denied", fmt.Sprintf("Cannot write to %s (%s). Reinstall into your user folder or adjust permissions.", targetDir, err.Error()), 4)
	}
	probePath := probeFile.Name()
	_ = probeFile.Close()
	_ = os.Remove(probePath)

	stopSpinner := func() {}
	if r.wantsText(o) && !o.Quiet && isTerminal(r.Diagnostics) {
		stopSpinner = startTTYStatusSpinner(r.Diagnostics, fmt.Sprintf("Downloading rastrata %s (%s)...", manifest.Version, platform))
	}
	archiveBytes, err := downloadVerifiedArchive(ctx, artifact)
	stopSpinner()
	if err != nil {
		return r.localError(o, "update_failed", err.Error(), 4)
	}

	binBytes, err := extractBinaryFromArchive(archiveBytes, artifact.Name)
	if err != nil {
		return r.localError(o, "update_failed", err.Error(), 4)
	}

	staged, err := os.CreateTemp(targetDir, ".rastrata-new-*")
	if err != nil {
		return r.localError(o, "update_failed", fmt.Sprintf("Could not create staging file in %s: %s", targetDir, err.Error()), 4)
	}
	stagedPath := staged.Name()
	cleanupStaged := true
	defer func() {
		if cleanupStaged {
			_ = os.Remove(stagedPath)
		}
	}()
	if _, err := staged.Write(binBytes); err != nil {
		_ = staged.Close()
		return r.localError(o, "update_failed", "Could not write updated binary: "+err.Error(), 4)
	}
	if err := staged.Sync(); err != nil {
		_ = staged.Close()
		return r.localError(o, "update_failed", "Could not flush updated binary to disk: "+err.Error(), 4)
	}
	if err := staged.Close(); err != nil {
		return r.localError(o, "update_failed", "Could not close staged binary: "+err.Error(), 4)
	}

	if err := replaceExecutable(stagedPath, exePath); err != nil {
		return r.localError(o, "update_failed", fmt.Sprintf("Could not replace %s: %s", exePath, err.Error()), 4)
	}
	cleanupStaged = false

	res := hostedUpdateResult{
		Current:         current,
		Latest:          manifest.Version,
		Platform:        platform,
		UpToDate:        true,
		UpdateAvailable: false,
		Updated:         true,
		Location:        exePath,
		ReleaseDate:     manifest.Date,
	}
	return agentJSON(r, o, res)
}

func downloadVerifiedArchive(ctx context.Context, artifact releaseArtifact) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, artifact.URL, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "rastrata/"+buildinfo.Version+" ("+lifecyclePlatform()+")")
	resp, err := lifecycleHTTPClient(60 * time.Second).Do(req)
	if err != nil {
		return nil, fmt.Errorf("download failed: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("download failed: HTTP %d", resp.StatusCode)
	}
	data, err := io.ReadAll(io.LimitReader(resp.Body, maxArchiveBytes+1))
	if err != nil {
		return nil, fmt.Errorf("download interrupted: %w", err)
	}
	if int64(len(data)) > maxArchiveBytes {
		return nil, errors.New("downloaded archive exceeded maximum size limit")
	}
	if artifact.Bytes > 0 && int64(len(data)) != artifact.Bytes {
		return nil, fmt.Errorf("archive size mismatch: expected %d bytes, got %d", artifact.Bytes, len(data))
	}
	if strings.TrimSpace(artifact.SHA256) == "" {
		return nil, errors.New("release manifest missing SHA-256 checksum; refusing to install")
	}
	sum := sha256.Sum256(data)
	actual := hex.EncodeToString(sum[:])
	if !strings.EqualFold(actual, strings.TrimSpace(artifact.SHA256)) {
		return nil, fmt.Errorf("SHA-256 checksum mismatch for %s (expected %s, got %s)", artifact.Name, artifact.SHA256, actual)
	}
	return data, nil
}

// startTTYStatusSpinner displays a minimal MiniDot spinner on w and returns a stop func that clears the line.
func startTTYStatusSpinner(w io.Writer, label string) func() {
	frames := []string{"⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"}
	done := make(chan struct{})
	stopped := make(chan struct{})
	go func() {
		defer close(stopped)
		ticker := time.NewTicker(90 * time.Millisecond)
		defer ticker.Stop()
		i := 0
		fmt.Fprintf(w, "\r%s %s", frames[0], label)
		for {
			select {
			case <-done:
				fmt.Fprintf(w, "\r%s\r", strings.Repeat(" ", len(label)+4))
				return
			case <-ticker.C:
				i = (i + 1) % len(frames)
				fmt.Fprintf(w, "\r%s %s", frames[i], label)
			}
		}
	}()
	var once sync.Once
	return func() {
		once.Do(func() {
			close(done)
			<-stopped
		})
	}
}

// ---- hosted doctor --------------------------------------------------------------------------

func runHostedDoctor(r Runner, ctx context.Context, o Options) int {
	if len(o.Args) != 1 || len(o.Flags) > 0 {
		return agentUsage(r, o, "doctor takes no arguments or options", "doctor")
	}
	checkCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()

	var (
		wg            sync.WaitGroup
		cliCheck      hostedDoctorCheck
		pathCheck     hostedDoctorCheck
		configCheck   hostedDoctorCheck
		authCheck     hostedDoctorCheck
		networkCheck  hostedDoctorCheck
		networkFailed bool
		authFailed    bool
	)

	exePath, exeErr := lifecycleExecutable()

	// Check 1: CLI version + latest release + writability (concurrent).
	wg.Add(1)
	go func() {
		defer wg.Done()
		cliCheck = runDoctorCLICheck(checkCtx, exePath, exeErr)
	}()

	// Check 2: PATH resolution & duplicate shadow check.
	wg.Add(1)
	go func() {
		defer wg.Done()
		pathCheck = runDoctorPathCheck(exePath, exeErr)
	}()

	// Check 3: Config file validity & Unix permissions.
	wg.Add(1)
	go func() {
		defer wg.Done()
		configCheck = runDoctorConfigCheck()
	}()

	// Check 4 & 5: Auth & network reachability.
	wg.Add(1)
	go func() {
		defer wg.Done()
		authCheck, networkCheck, authFailed, networkFailed = runDoctorAuthAndNetworkChecks(checkCtx, o)
	}()

	wg.Wait()

	checks := []hostedDoctorCheck{cliCheck, pathCheck, configCheck, authCheck, networkCheck}
	healthy := true
	for _, c := range checks {
		if c.Status == "fail" {
			healthy = false
		}
	}
	report := hostedDoctorReport{
		Version:  buildinfo.Version,
		Platform: lifecyclePlatform(),
		Healthy:  healthy,
		Checks:   checks,
	}
	if exit := agentJSON(r, o, report); exit != 0 {
		return exit
	}
	if networkFailed {
		return 4
	}
	if authFailed || !healthy {
		return 3
	}
	return 0
}

func runDoctorCLICheck(ctx context.Context, exePath string, exeErr error) hostedDoctorCheck {
	detail := fmt.Sprintf("rastrata %s (%s)", buildinfo.Version, lifecyclePlatform())
	if exeErr == nil && exePath != "" {
		detail += " at " + exePath
	}
	if manifest, err := fetchReleaseManifest(ctx); err == nil {
		writeUpdateCheckCache(manifest.Version)
		if compareSemver(buildinfo.Version, manifest.Version) < 0 {
			return hostedDoctorCheck{
				ID:     "cli",
				Status: "warn",
				Title:  "CLI version",
				Detail: fmt.Sprintf("%s -> %s available (%s)", buildinfo.Version, manifest.Version, exePath),
				Fix:    "Run rastrata update",
			}
		}
		detail = fmt.Sprintf("rastrata %s (up to date) at %s", buildinfo.Version, exePath)
	}
	return hostedDoctorCheck{
		ID:     "cli",
		Status: "pass",
		Title:  "CLI version",
		Detail: detail,
	}
}

func runDoctorPathCheck(exePath string, exeErr error) hostedDoctorCheck {
	if exeErr != nil || exePath == "" {
		return hostedDoctorCheck{
			ID:     "path",
			Status: "warn",
			Title:  "Shell PATH",
			Detail: "Could not resolve executable path",
		}
	}
	found, err := lifecycleLookPath("rastrata")
	if err != nil {
		dir := filepath.Dir(exePath)
		fix := fmt.Sprintf(`Add %s to PATH (e.g. export PATH="%s:$PATH")`, dir, dir)
		if runtime.GOOS == "windows" {
			fix = fmt.Sprintf("Add %s to your User PATH environment variable and open a new terminal", dir)
		}
		return hostedDoctorCheck{
			ID:     "path",
			Status: "warn",
			Title:  "Shell PATH",
			Detail: "rastrata is not on PATH",
			Fix:    fix,
		}
	}
	resolvedFound := found
	if r, err := filepath.EvalSymlinks(found); err == nil {
		resolvedFound = r
	}
	resolvedExe := exePath
	if r, err := filepath.EvalSymlinks(exePath); err == nil {
		resolvedExe = r
	}
	if !strings.EqualFold(filepath.Clean(resolvedFound), filepath.Clean(resolvedExe)) {
		return hostedDoctorCheck{
			ID:     "path",
			Status: "warn",
			Title:  "Shell PATH",
			Detail: fmt.Sprintf("PATH resolves rastrata to %s instead of %s", found, exePath),
			Fix:    "Remove the duplicate binary or reorder PATH so your current install comes first",
		}
	}
	return hostedDoctorCheck{
		ID:     "path",
		Status: "pass",
		Title:  "Shell PATH",
		Detail: found,
	}
}

func runDoctorConfigCheck() hostedDoctorCheck {
	connPath, err := api.ConnectionsPath(os.Getenv)
	if err != nil {
		return hostedDoctorCheck{
			ID:     "config",
			Status: "fail",
			Title:  "Configuration",
			Detail: err.Error(),
			Fix:    "Set RASTRATA_CONFIG_DIR to a private writable directory",
		}
	}
	info, statErr := os.Stat(connPath)
	if errors.Is(statErr, fs.ErrNotExist) {
		return hostedDoctorCheck{
			ID:     "config",
			Status: "pass",
			Title:  "Configuration",
			Detail: "No connections file yet (" + filepath.Dir(connPath) + ")",
		}
	}
	if statErr != nil {
		return hostedDoctorCheck{
			ID:     "config",
			Status: "fail",
			Title:  "Configuration",
			Detail: statErr.Error(),
			Fix:    "Check directory permissions for " + filepath.Dir(connPath),
		}
	}
	if fileModeTooOpen(info) {
		return hostedDoctorCheck{
			ID:     "config",
			Status: "fail",
			Title:  "Configuration",
			Detail: fmt.Sprintf("%s has overly permissive mode %04o", connPath, info.Mode().Perm()),
			Fix:    "Run chmod 600 " + connPath,
		}
	}
	conns, err := api.LoadConnections(os.Getenv)
	if err != nil {
		return hostedDoctorCheck{
			ID:     "config",
			Status: "fail",
			Title:  "Configuration",
			Detail: err.Error(),
			Fix:    "Move the corrupt file aside and run rastrata login",
		}
	}
	return hostedDoctorCheck{
		ID:     "config",
		Status: "pass",
		Title:  "Configuration",
		Detail: fmt.Sprintf("%d connected business(es) in %s", len(conns), connPath),
	}
}

func runDoctorAuthAndNetworkChecks(ctx context.Context, o Options) (authCheck, netCheck hostedDoctorCheck, authFailed, netFailed bool) {
	conn, _ := connectionHere(o)
	cred, source, credErr := credentialFor(&o)
	endpoint := o.Endpoint

	// Measure endpoint reachability directly.
	t0 := time.Now()
	healthReachable, latency, netErr := probeEndpointReachability(ctx, endpoint)
	if !healthReachable && cred == "" {
		// No credentials and endpoint unreachable.
		netCheck = hostedDoctorCheck{
			ID:     "network",
			Status: "fail",
			Title:  "Rastrata service",
			Detail: fmt.Sprintf("Could not reach %s (%s)", endpoint, netErr),
			Fix:    "Check internet access and RASTRATA_API_URL",
		}
		authCheck = hostedDoctorCheck{
			ID:     "auth",
			Status: "warn",
			Title:  "Authentication",
			Detail: "Not signed in",
			Fix:    "Run rastrata login",
		}
		return authCheck, netCheck, false, true
	}

	if credErr != nil {
		authCheck = hostedDoctorCheck{
			ID:     "auth",
			Status: "fail",
			Title:  "Authentication",
			Detail: credErr.Error(),
			Fix:    "Run rastrata login or check RASTRATA_TOKEN",
		}
		authFailed = true
	} else if cred == "" && source == "none" && !o.EndpointGiven {
		authCheck = hostedDoctorCheck{
			ID:     "auth",
			Status: "warn",
			Title:  "Authentication",
			Detail: "Not signed in",
			Fix:    "Run rastrata login",
		}
	} else {
		st := lookAtService(ctx, o)
		elapsed := time.Since(t0).Round(time.Millisecond)
		if !st.Reachable {
			netCheck = hostedDoctorCheck{
				ID:     "network",
				Status: "fail",
				Title:  "Rastrata service",
				Detail: fmt.Sprintf("%s did not answer", endpoint),
				Fix:    "Check internet access and RASTRATA_API_URL",
			}
			authCheck = hostedDoctorCheck{
				ID:     "auth",
				Status: "warn",
				Title:  "Authentication",
				Detail: "Could not verify credentials while offline",
			}
			return authCheck, netCheck, false, true
		}
		healthReachable = true
		latency = elapsed
		if !st.Authenticated {
			detail := "Credentials rejected"
			if st.ErrorCode != "" {
				detail = "Credentials rejected (" + st.ErrorCode + ")"
			}
			authCheck = hostedDoctorCheck{
				ID:     "auth",
				Status: "fail",
				Title:  "Authentication",
				Detail: detail,
				Fix:    "Run rastrata login",
			}
			authFailed = true
		} else {
			who := st.Label
			if who == "" {
				who = st.Principal
			}
			if conn != nil && conn.WorkspaceName != "" {
				who = conn.WorkspaceName + " (" + who + ")"
			}
			access := accessModeLabel(st.Permissions)
			detail := fmt.Sprintf("Signed in as %s, access: %s", who, access)
			status := "pass"
			fix := ""
			expStr := st.ExpiresAt
			if expStr == "" && conn != nil {
				expStr = conn.ExpiresAt
			}
			if exp, err := time.Parse(time.RFC3339, expStr); err == nil {
				if rem := time.Until(exp); rem < 14*24*time.Hour {
					status = "warn"
					detail += fmt.Sprintf(" (expires %s)", longDay(expStr))
					fix = "Run rastrata login to renew access"
				} else if day := longDay(expStr); day != "" {
					detail += fmt.Sprintf(", expires %s", day)
				}
			}
			authCheck = hostedDoctorCheck{
				ID:     "auth",
				Status: status,
				Title:  "Authentication",
				Detail: detail,
				Fix:    fix,
			}
		}
	}

	if healthReachable {
		netCheck = hostedDoctorCheck{
			ID:     "network",
			Status: "pass",
			Title:  "Rastrata service",
			Detail: fmt.Sprintf("%s reachable (%s)", endpoint, latency.Round(time.Millisecond)),
		}
	} else {
		netCheck = hostedDoctorCheck{
			ID:     "network",
			Status: "fail",
			Title:  "Rastrata service",
			Detail: fmt.Sprintf("Could not reach %s (%s)", endpoint, netErr),
			Fix:    "Check internet access and RASTRATA_API_URL",
		}
		netFailed = true
	}
	return authCheck, netCheck, authFailed, netFailed
}

func probeEndpointReachability(ctx context.Context, endpoint string) (bool, time.Duration, string) {
	parsed, err := url.Parse(endpoint)
	if err != nil {
		return false, 0, err.Error()
	}
	t0 := time.Now()
	probeURL := strings.TrimRight(endpoint, "/") + "/health"
	if parsed.Host == "app.rastrata.com" {
		probeURL = strings.TrimRight(endpoint, "/") + "/auth/health"
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, probeURL, nil)
	if err != nil {
		return false, 0, err.Error()
	}
	resp, err := lifecycleHTTPClient(2500 * time.Millisecond).Do(req)
	if err != nil {
		// Fall back to TCP dial check if health path differs.
		hostPort := parsed.Host
		if !strings.Contains(hostPort, ":") {
			if parsed.Scheme == "https" {
				hostPort += ":443"
			} else {
				hostPort += ":80"
			}
		}
		dialer := net.Dialer{Timeout: 2 * time.Second}
		conn, dialErr := dialer.DialContext(ctx, "tcp", hostPort)
		if dialErr != nil {
			return false, time.Since(t0), dialErr.Error()
		}
		_ = conn.Close()
		return true, time.Since(t0), ""
	}
	_ = resp.Body.Close()
	return true, time.Since(t0), ""
}

// ---- hosted uninstall -----------------------------------------------------------------------

func runHostedUninstall(r Runner, _ context.Context, o Options) int {
	const usage = "uninstall [--purge] [--yes|-y] [--dry-run|-n]"
	if len(o.Args) != 1 {
		return agentUsage(r, o, "uninstall takes options only", usage)
	}
	if problem := flagProblem(o, []string{"yes", "purge", "dry-run"}, nil, "yes", "purge", "dry-run"); problem != "" {
		return agentUsage(r, o, problem, usage)
	}
	yes := o.Flags["yes"] == "true"
	purge := o.Flags["purge"] == "true"
	dryRun := o.Flags["dry-run"] == "true"

	exePath, err := lifecycleExecutable()
	if err != nil {
		return r.localError(o, "executable_unavailable", "Could not locate the running rastrata binary: "+err.Error(), 4)
	}
	if mgr, _, uninstallCmd := packageManagerHint(exePath); mgr != "" {
		return r.localError(o, "managed_installation", fmt.Sprintf("rastrata is managed by %s (%s). Uninstall it with: %s", mgr, exePath, uninstallCmd), 3)
	}

	targets := []string{exePath}
	var kept []string
	connPath, connErr := api.ConnectionsPath(os.Getenv)
	connectionsExist := false
	if connErr == nil {
		if _, err := os.Stat(connPath); err == nil {
			connectionsExist = true
			if purge {
				targets = append(targets, connPath)
			} else {
				kept = append(kept, connPath)
			}
		}
	}
	if purge {
		if cachePath, err := updateCheckCachePath(); err == nil {
			if _, err := os.Stat(cachePath); err == nil {
				targets = append(targets, cachePath)
			}
		}
		if tokenDir := tokenCacheDirFor(o.Directory); tokenDir != "" {
			if _, err := os.Stat(tokenDir); err == nil {
				targets = append(targets, tokenDir)
			}
		}
	}

	if dryRun {
		return agentJSON(r, o, hostedUninstallResult{
			Removed:          targets,
			Kept:             kept,
			DryRun:           true,
			Purged:           purge,
			ExecutablePath:   exePath,
			ConnectionsExist: connectionsExist,
		})
	}

	if !yes {
		if !isTerminal(r.Diagnostics) || r.Input == nil {
			return r.localError(o, "confirmation_required", "Pass --yes (-y) to uninstall non-interactively, or --dry-run to preview.", 2)
		}
		fmt.Fprintf(r.Diagnostics, "Remove %s", exePath)
		if purge && connectionsExist {
			fmt.Fprintf(r.Diagnostics, " and saved credentials (%s)", connPath)
		}
		fmt.Fprint(r.Diagnostics, "? [y/N] ")
		line, _ := bufio.NewReader(r.Input).ReadString('\n')
		answer := strings.ToLower(strings.TrimSpace(line))
		if answer != "y" && answer != "yes" {
			return r.localError(o, "cancelled", "Uninstall cancelled.", 3)
		}
	}

	var removed []string
	if purge {
		if connectionsExist {
			if err := os.Remove(connPath); err == nil {
				removed = append(removed, connPath)
			}
		}
		api.ClearAllCachedTokens(tokenCacheDirFor(o.Directory))
		if cachePath, err := updateCheckCachePath(); err == nil {
			if err := os.Remove(cachePath); err == nil {
				removed = append(removed, cachePath)
			}
		}
	}
	if err := removeExecutable(exePath); err != nil {
		return r.localError(o, "uninstall_failed", fmt.Sprintf("Could not remove %s: %s", exePath, err.Error()), 4)
	}
	removed = append([]string{exePath}, removed...)

	return agentJSON(r, o, hostedUninstallResult{
		Removed:          removed,
		Kept:             kept,
		DryRun:           false,
		Purged:           purge,
		ExecutablePath:   exePath,
		ConnectionsExist: connectionsExist && !purge,
	})
}

// ---- passive 24h update notifier (gh / claude standard) -------------------------------------

func updateCheckCachePath() (string, error) {
	if custom := strings.TrimSpace(os.Getenv("RASTRATA_CACHE_DIR")); custom != "" {
		return filepath.Join(custom, "update-check.json"), nil
	}
	dir, err := os.UserCacheDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(dir, "rastrata", "update-check.json"), nil
}

func readUpdateCheckCache() (updateCheckCache, bool) {
	p, err := updateCheckCachePath()
	if err != nil {
		return updateCheckCache{}, false
	}
	raw, err := os.ReadFile(p)
	if err != nil {
		return updateCheckCache{}, false
	}
	var c updateCheckCache
	if err := json.Unmarshal(raw, &c); err != nil || c.LatestVersion == "" {
		return updateCheckCache{}, false
	}
	return c, true
}

func writeUpdateCheckCache(latest string) {
	if strings.TrimSpace(latest) == "" {
		return
	}
	p, err := updateCheckCachePath()
	if err != nil {
		return
	}
	if err := os.MkdirAll(filepath.Dir(p), 0o700); err != nil {
		return
	}
	raw, err := json.Marshal(updateCheckCache{
		CheckedAt:     time.Now().UTC(),
		LatestVersion: strings.TrimSpace(latest),
	})
	if err != nil {
		return
	}
	_ = os.WriteFile(p, raw, 0o600)
}

func shouldNotifyUpdates(r Runner, o Options) bool {
	if !buildinfo.CommandLineOnly() {
		return false
	}
	if o.Quiet || (o.Format == "json" && o.FormatGiven) || o.Format == "csv" {
		return false
	}
	if !isTerminal(r.Output) || !isTerminal(r.Diagnostics) {
		return false
	}
	if strings.TrimSpace(os.Getenv("CI")) != "" || strings.TrimSpace(os.Getenv(noUpdateNotifierVariable)) != "" {
		return false
	}
	if len(o.Args) > 0 {
		switch o.Args[0] {
		case "update", "upgrade", "uninstall", "doctor", "completion", "version", "tui", "schema":
			return false
		}
	}
	return true
}

// startBackgroundUpdateCheck refreshes the 24h update cache in the background without ever
// adding latency to fast commands or printing network errors.
func startBackgroundUpdateCheck(ctx context.Context, r Runner, o Options) func() {
	if !shouldNotifyUpdates(r, o) {
		return func() {}
	}
	if cached, ok := readUpdateCheckCache(); ok && time.Since(cached.CheckedAt) < updateCheckTTL {
		return func() {}
	}
	bgCtx, cancel := context.WithTimeout(ctx, 2*time.Second)
	go func() {
		defer cancel()
		if manifest, err := fetchReleaseManifest(bgCtx); err == nil {
			writeUpdateCheckCache(manifest.Version)
		}
	}()
	return cancel
}

func maybePrintUpdateNotice(r Runner, o Options) {
	if !shouldNotifyUpdates(r, o) {
		return
	}
	cached, ok := readUpdateCheckCache()
	if !ok || compareSemver(buildinfo.Version, cached.LatestVersion) >= 0 {
		return
	}
	msg := fmt.Sprintf("Update available: %s -> %s  Run rastrata update", buildinfo.Version, cached.LatestVersion)
	if shouldStyle(r.Diagnostics, o) {
		t := newLedgerTheme(r.Diagnostics, o)
		fmt.Fprintln(r.Diagnostics, "\n"+t.muted.Render(msg))
		return
	}
	fmt.Fprintln(r.Diagnostics, "\n"+msg)
}

// ---- shared flag validation with typo suggestions -------------------------------------------

// flagProblem validates command-local flags and suggests the closest valid flag on typos.
func flagProblem(o Options, allowed, valued []string, booleans ...string) string {
	known := make(map[string]bool, len(allowed))
	for _, name := range allowed {
		known[name] = true
	}
	names := make([]string, 0, len(o.Flags))
	for name := range o.Flags {
		names = append(names, name)
	}
	sort.Strings(names)
	for _, name := range names {
		if !known[name] {
			if match := closestMatch(name, allowed); match != "" {
				return fmt.Sprintf("unknown option --%s; did you mean \"--%s\"?", name, match)
			}
			return "unknown option --" + name
		}
	}
	for _, name := range valued {
		if value, given := o.Flags[name]; given && (value == "" || value == "true") {
			return "--" + name + " needs a value"
		}
	}
	for _, name := range booleans {
		if value, given := o.Flags[name]; given && value != "true" && value != "false" {
			return "--" + name + " takes no value"
		}
	}
	return ""
}

// ---- Swiss-ledger renderers for update, doctor, uninstall -----------------------------------

func renderHostedUpdateText(t ledgerTheme, data json.RawMessage) (string, bool) {
	var res hostedUpdateResult
	if err := json.Unmarshal(data, &res); err != nil || res.Latest == "" || res.Platform == "" {
		return "", false
	}
	if res.Updated {
		pairs := [][2]string{
			{"Version", fmt.Sprintf("%s -> %s", res.Current, res.Latest)},
			{"Location", res.Location},
		}
		if res.ReleaseDate != "" {
			pairs = append(pairs, [2]string{"Released", res.ReleaseDate})
		}
		return t.renderKV("UPDATED", "", t.topRule(), pairs), true
	}
	if res.UpdateAvailable {
		pairs := [][2]string{
			{"Current", res.Current},
			{"Latest", res.Latest},
			{"Next", "rastrata update"},
		}
		return t.renderKV("UPDATE AVAILABLE", "", t.attentionRule(), pairs), true
	}
	return t.finalize(fmt.Sprintf("Already up to date (%s).", t.command.Render("rastrata "+res.Current))), true
}

func renderHostedDoctorText(t ledgerTheme, data json.RawMessage) (string, bool) {
	var rep hostedDoctorReport
	if err := json.Unmarshal(data, &rep); err != nil || len(rep.Checks) == 0 || rep.Platform == "" {
		return "", false
	}
	var b strings.Builder
	b.WriteString(t.title.Render("RASTRATA DOCTOR") + "  " + t.muted.Render(rep.Version+"  "+rep.Platform) + "\n")
	rule := t.topRule()
	for _, c := range rep.Checks {
		if c.Status == "fail" {
			rule = t.errorRule()
			break
		}
		if c.Status == "warn" {
			rule = t.attentionRule()
		}
	}
	b.WriteString(rule + "\n")
	for _, c := range rep.Checks {
		var icon string
		switch c.Status {
		case "pass":
			icon = t.ink.Render("✓")
		case "warn":
			icon = t.orange.Bold(t.styled).Render("■")
		default:
			icon = t.red.Bold(t.styled).Render("■")
		}
		pad := 18 - ansi.StringWidth(c.Title)
		if pad < 2 {
			pad = 2
		}
		b.WriteString(icon + " " + t.command.Render(c.Title) + strings.Repeat(" ", pad) + t.value.Render(c.Detail) + "\n")
		if c.Fix != "" {
			b.WriteString(strings.Repeat(" ", 20) + t.muted.Render(c.Fix) + "\n")
		}
	}
	return t.finalize(strings.TrimRight(b.String(), "\n")), true
}

func renderHostedUninstallText(t ledgerTheme, data json.RawMessage) (string, bool) {
	var res hostedUninstallResult
	if err := json.Unmarshal(data, &res); err != nil || res.ExecutablePath == "" {
		return "", false
	}
	heading := "UNINSTALLED"
	if res.DryRun {
		heading = "UNINSTALL PREVIEW"
	}
	var pairs [][2]string
	for _, p := range res.Removed {
		label := "Removed"
		if res.DryRun {
			label = "Would remove"
		}
		pairs = append(pairs, [2]string{label, p})
	}
	for _, p := range res.Kept {
		pairs = append(pairs, [2]string{"Kept", p})
	}
	var b strings.Builder
	b.WriteString(t.renderKV(heading, "", t.topRule(), pairs))
	if res.ConnectionsExist && !res.Purged {
		b.WriteString("\n\n" + t.muted.Render("Saved credentials were kept. Pass --purge or run rastrata logout --all to remove them."))
	}
	return t.finalize(b.String()), true
}
