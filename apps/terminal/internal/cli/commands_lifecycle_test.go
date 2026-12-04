package cli

import (
	"archive/tar"
	"archive/zip"
	"bytes"
	"compress/gzip"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/Gant-Street/rastrata/apps/terminal/internal/buildinfo"
)

func buildTestTarGz(t *testing.T, topDir, binRel string, binBytes []byte, corruptInnerSum bool) []byte {
	t.Helper()
	var buf bytes.Buffer
	gz := gzip.NewWriter(&buf)
	tw := tar.NewWriter(gz)

	writeEntry := func(rel string, data []byte, mode int64) {
		hdr := &tar.Header{
			Name: topDir + "/" + rel,
			Mode: mode,
			Size: int64(len(data)),
		}
		if err := tw.WriteHeader(hdr); err != nil {
			t.Fatalf("tar header %s: %v", rel, err)
		}
		if _, err := tw.Write(data); err != nil {
			t.Fatalf("tar write %s: %v", rel, err)
		}
	}
	sum := sha256.Sum256(binBytes)
	sumHex := hex.EncodeToString(sum[:])
	if corruptInnerSum {
		sumHex = strings.Repeat("0", 64)
	}
	writeEntry(binRel, binBytes, 0o755)
	writeEntry("SHA256SUMS", []byte(sumHex+"  "+binRel+"\n"), 0o644)
	if err := tw.Close(); err != nil {
		t.Fatalf("tar close: %v", err)
	}
	if err := gz.Close(); err != nil {
		t.Fatalf("gzip close: %v", err)
	}
	return buf.Bytes()
}

func buildTestZip(t *testing.T, topDir, binRel string, binBytes []byte) []byte {
	t.Helper()
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	writeEntry := func(rel string, data []byte) {
		w, err := zw.Create(topDir + "/" + rel)
		if err != nil {
			t.Fatalf("zip create %s: %v", rel, err)
		}
		if _, err := w.Write(data); err != nil {
			t.Fatalf("zip write %s: %v", rel, err)
		}
	}
	sum := sha256.Sum256(binBytes)
	writeEntry(binRel, binBytes)
	writeEntry("SHA256SUMS", []byte(hex.EncodeToString(sum[:])+"  "+binRel+"\n"))
	if err := zw.Close(); err != nil {
		t.Fatalf("zip close: %v", err)
	}
	return buf.Bytes()
}

func TestCompareSemver(t *testing.T) {
	cases := []struct {
		a, b string
		want int
	}{
		{"0.4.1", "0.4.2", -1},
		{"0.4.2", "0.4.10", -1},
		{"0.4.2", "0.4.2", 0},
		{"0.4.10", "0.4.2", 1},
		{"1.0.0", "0.9.9", 1},
		{"dev", "0.4.1", -1},
		{"v0.4.2", "0.4.2", 0},
	}
	for _, tc := range cases {
		if got := compareSemver(tc.a, tc.b); got != tc.want {
			t.Errorf("compareSemver(%q, %q) = %d, want %d", tc.a, tc.b, got, tc.want)
		}
	}
}

func TestHostedUpdateTarGzCheckAndAtomicSwap(t *testing.T) {
	commandLineOnly(t)
	origVer := buildinfo.Version
	buildinfo.Version = "0.4.1"
	t.Cleanup(func() { buildinfo.Version = origVer })

	tmp := t.TempDir()
	t.Setenv("RASTRATA_CACHE_DIR", filepath.Join(tmp, "cache"))
	fakeBin := filepath.Join(tmp, "rastrata")
	if err := os.WriteFile(fakeBin, []byte("old-binary-0.4.1"), 0o755); err != nil {
		t.Fatal(err)
	}
	origExe, origPlat := lifecycleExecutable, lifecyclePlatform
	lifecycleExecutable = func() (string, error) { return fakeBin, nil }
	lifecyclePlatform = func() string { return "darwin-arm64" }
	t.Cleanup(func() {
		lifecycleExecutable = origExe
		lifecyclePlatform = origPlat
	})

	newBin := []byte("new-binary-0.4.2-payload")
	archive := buildTestTarGz(t, "rastrata-cli-0.4.2-darwin-arm64", "bin/rastrata", newBin, false)
	archSum := sha256.Sum256(archive)
	archHex := hex.EncodeToString(archSum[:])

	var srv *httptest.Server
	srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/release.json":
			_ = json.NewEncoder(w).Encode(releaseManifest{
				Version: "0.4.2",
				Date:    "2026-12-04",
				CLI: []releaseArtifact{{
					Platform: "darwin-arm64",
					Name:     "rastrata-cli-0.4.2-darwin-arm64.tar.gz",
					URL:      srv.URL + "/downloads/rastrata-cli-0.4.2-darwin-arm64.tar.gz",
					SHA256:   archHex,
					Bytes:    int64(len(archive)),
				}},
			})
		case "/downloads/rastrata-cli-0.4.2-darwin-arm64.tar.gz":
			_, _ = w.Write(archive)
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(srv.Close)
	t.Setenv(releaseURLVariable, srv.URL+"/release.json")

	// 1. --check previews without modifying the binary.
	var out, diag bytes.Buffer
	exit := Runner{Output: &out, Diagnostics: &diag}.Run(context.Background(), []string{"update", "--check", "--format", "text"})
	if exit != 0 {
		t.Fatalf("update --check exit=%d out=%s diag=%s", exit, out.String(), diag.String())
	}
	if !strings.Contains(out.String(), "0.4.2") || !strings.Contains(out.String(), "rastrata update") {
		t.Fatalf("unexpected --check output:\n%s", out.String())
	}
	gotBefore, _ := os.ReadFile(fakeBin)
	if string(gotBefore) != "old-binary-0.4.1" {
		t.Fatalf("--check modified binary: %q", string(gotBefore))
	}

	// 2. Real update downloads, verifies SHA-256 + SHA256SUMS, and atomically replaces binary.
	out.Reset()
	diag.Reset()
	exit = Runner{Output: &out, Diagnostics: &diag}.Run(context.Background(), []string{"update", "--format", "text"})
	if exit != 0 {
		t.Fatalf("update exit=%d out=%s diag=%s", exit, out.String(), diag.String())
	}
	if !strings.Contains(out.String(), "0.4.1 -> 0.4.2") {
		t.Fatalf("expected version transition in output:\n%s", out.String())
	}
	gotAfter, err := os.ReadFile(fakeBin)
	if err != nil {
		t.Fatal(err)
	}
	if string(gotAfter) != string(newBin) {
		t.Fatalf("binary not updated: got %q want %q", string(gotAfter), string(newBin))
	}

	// 3. Running upgrade once already on 0.4.2 reports up-to-date cleanly.
	buildinfo.Version = "0.4.2"
	out.Reset()
	diag.Reset()
	exit = Runner{Output: &out, Diagnostics: &diag}.Run(context.Background(), []string{"upgrade", "--format", "text"})
	if exit != 0 || !strings.Contains(out.String(), "Already up to date") {
		t.Fatalf("expected up-to-date message, exit=%d out=%s diag=%s", exit, out.String(), diag.String())
	}
}

func TestHostedUpdateWindowsZipExtractAndTamperRejection(t *testing.T) {
	commandLineOnly(t)
	origVer := buildinfo.Version
	buildinfo.Version = "0.4.1"
	t.Cleanup(func() { buildinfo.Version = origVer })

	// Verify zip extraction works on every OS (including macOS/Linux unit tests).
	winBin := []byte("MZ-new-windows-binary-0.4.2")
	zipBytes := buildTestZip(t, "rastrata-cli-0.4.2-windows-amd64", "bin/rastrata.exe", winBin)
	extracted, err := extractBinaryFromArchive(zipBytes, "rastrata-cli-0.4.2-windows-amd64.zip")
	if err != nil || string(extracted) != string(winBin) {
		t.Fatalf("zip extract failed: err=%v got=%q", err, string(extracted))
	}

	// Tampered archive checksum MUST fail closed and never touch the running binary.
	tmp := t.TempDir()
	t.Setenv("RASTRATA_CACHE_DIR", filepath.Join(tmp, "cache"))
	fakeBin := filepath.Join(tmp, "rastrata")
	if err := os.WriteFile(fakeBin, []byte("untouched-binary"), 0o755); err != nil {
		t.Fatal(err)
	}
	origExe, origPlat := lifecycleExecutable, lifecyclePlatform
	lifecycleExecutable = func() (string, error) { return fakeBin, nil }
	lifecyclePlatform = func() string { return "darwin-arm64" }
	t.Cleanup(func() {
		lifecycleExecutable = origExe
		lifecyclePlatform = origPlat
	})

	badArchive := buildTestTarGz(t, "rastrata-cli-0.4.2-darwin-arm64", "bin/rastrata", []byte("evil"), false)
	var srv *httptest.Server
	srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/release.json" {
			_ = json.NewEncoder(w).Encode(releaseManifest{
				Version: "0.4.2",
				CLI: []releaseArtifact{{
					Platform: "darwin-arm64",
					Name:     "rastrata-cli-0.4.2-darwin-arm64.tar.gz",
					URL:      srv.URL + "/bad.tar.gz",
					SHA256:   strings.Repeat("a", 64),
					Bytes:    int64(len(badArchive)),
				}},
			})
			return
		}
		_, _ = w.Write(badArchive)
	}))
	t.Cleanup(srv.Close)
	t.Setenv(releaseURLVariable, srv.URL+"/release.json")

	var out, diag bytes.Buffer
	exit := Runner{Output: &out, Diagnostics: &diag}.Run(context.Background(), []string{"update"})
	if exit == 0 {
		t.Fatalf("tampered archive should have been rejected: out=%s", out.String())
	}
	if !strings.Contains(diag.String(), "SHA-256 checksum mismatch") {
		t.Fatalf("expected checksum mismatch diagnostic, got: %s", diag.String())
	}
	stillThere, _ := os.ReadFile(fakeBin)
	if string(stillThere) != "untouched-binary" {
		t.Fatalf("tampered update modified binary: %q", string(stillThere))
	}

	// Tampered inner SHA256SUMS must also fail closed.
	corruptInner := buildTestTarGz(t, "rastrata-cli-0.4.2-darwin-arm64", "bin/rastrata", []byte("evil"), true)
	if _, err := extractBinaryFromArchive(corruptInner, "rastrata-cli-0.4.2-darwin-arm64.tar.gz"); err == nil || !strings.Contains(err.Error(), "checksum mismatch") {
		t.Fatalf("expected inner SHA256SUMS failure, got: %v", err)
	}

	// Untrusted host must be rejected.
	if err := validateDownloadURL("https://evil.example.com/rastrata.tar.gz", false); err == nil {
		t.Fatal("expected untrusted host to be rejected")
	}
	if err := validateDownloadURL("http://rastrata.com/downloads/rastrata.tar.gz", false); err == nil {
		t.Fatal("expected plaintext http://rastrata.com to be rejected")
	}
	if err := validateDownloadURL("https://rastrata.com/downloads/rastrata.tar.gz", false); err != nil {
		t.Fatalf("expected https://rastrata.com to be accepted: %v", err)
	}
}

func TestHostedUpdateRejectsHomebrewManagedInstall(t *testing.T) {
	commandLineOnly(t)
	origVer := buildinfo.Version
	buildinfo.Version = "0.4.1"
	t.Cleanup(func() { buildinfo.Version = origVer })

	origExe, origPlat := lifecycleExecutable, lifecyclePlatform
	lifecycleExecutable = func() (string, error) { return "/opt/homebrew/Cellar/rastrata/0.4.1/bin/rastrata", nil }
	lifecyclePlatform = func() string { return "darwin-arm64" }
	t.Cleanup(func() {
		lifecycleExecutable = origExe
		lifecyclePlatform = origPlat
	})

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(releaseManifest{
			Version: "0.4.2",
			CLI: []releaseArtifact{{
				Platform: "darwin-arm64",
				Name:     "rastrata-cli-0.4.2-darwin-arm64.tar.gz",
				URL:      "https://rastrata.com/downloads/rastrata-cli-0.4.2-darwin-arm64.tar.gz",
				SHA256:   strings.Repeat("b", 64),
			}},
		})
	}))
	t.Cleanup(srv.Close)
	t.Setenv(releaseURLVariable, srv.URL)
	t.Setenv("RASTRATA_CACHE_DIR", filepath.Join(t.TempDir(), "cache"))

	var out, diag bytes.Buffer
	exit := Runner{Output: &out, Diagnostics: &diag}.Run(context.Background(), []string{"update"})
	if exit != 3 || !strings.Contains(diag.String(), "brew upgrade rastrata") {
		t.Fatalf("expected Homebrew refusal, exit=%d diag=%s", exit, diag.String())
	}
}

func TestHostedDoctorChecksAndJSON(t *testing.T) {
	commandLineOnly(t)
	tmp := t.TempDir()
	t.Setenv("RASTRATA_CONFIG_DIR", filepath.Join(tmp, "config"))
	t.Setenv("RASTRATA_CACHE_DIR", filepath.Join(tmp, "cache"))

	fakeBin := filepath.Join(tmp, "rastrata")
	if err := os.WriteFile(fakeBin, []byte("bin"), 0o755); err != nil {
		t.Fatal(err)
	}
	origExe, origLook := lifecycleExecutable, lifecycleLookPath
	lifecycleExecutable = func() (string, error) { return fakeBin, nil }
	lifecycleLookPath = func(string) (string, error) { return fakeBin, nil }
	t.Cleanup(func() {
		lifecycleExecutable = origExe
		lifecycleLookPath = origLook
	})

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/release.json":
			_ = json.NewEncoder(w).Encode(releaseManifest{
				Version: buildinfo.Version,
				CLI:     []releaseArtifact{{Platform: lifecyclePlatform(), Name: "a.tar.gz", URL: "https://rastrata.com/downloads/a.tar.gz", SHA256: strings.Repeat("c", 64)}},
			})
		case "/health":
			w.WriteHeader(http.StatusOK)
		default:
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(map[string]any{
				"version": "rastrata-application-v1", "bookId": "local-book", "ok": true,
				"data": map[string]any{
					"enabled": true, "bookId": "local-book", "setup": nil, "mode": "hosted", "head": nil, "ownerAccess": "key",
					"permissions": []string{"read", "draft", "post", "configure", "correct", "close"},
					"principal":   map[string]any{"kind": "token", "tokenId": "0123456789abcdef", "label": "MacBook", "expiresAt": time.Now().Add(60 * 24 * time.Hour).UTC().Format(time.RFC3339)},
				},
			})
		}
	}))
	t.Cleanup(srv.Close)
	t.Setenv(releaseURLVariable, srv.URL+"/release.json")

	var out, diag bytes.Buffer
	exit := Runner{Output: &out, Diagnostics: &diag}.Run(context.Background(), []string{"doctor", "--endpoint", srv.URL, "--format", "text"})
	if exit != 0 {
		t.Fatalf("doctor exit=%d out=%s diag=%s", exit, out.String(), diag.String())
	}
	for _, want := range []string{"RASTRATA DOCTOR", "CLI version", "Shell PATH", "Configuration", "Authentication", "Rastrata service"} {
		if !strings.Contains(out.String(), want) {
			t.Errorf("doctor output missing %q:\n%s", want, out.String())
		}
	}

	// Verify open config permissions are caught on Unix.
	if runtime.GOOS != "windows" {
		if err := os.MkdirAll(filepath.Join(tmp, "config"), 0o700); err != nil {
			t.Fatal(err)
		}
		badConn := filepath.Join(tmp, "config", "connections.json")
		if err := os.WriteFile(badConn, []byte(`{"version":1,"connections":[]}`), 0o644); err != nil {
			t.Fatal(err)
		}
		out.Reset()
		diag.Reset()
		exit = Runner{Output: &out, Diagnostics: &diag}.Run(context.Background(), []string{"doctor", "--endpoint", srv.URL, "--format", "text"})
		if exit != 3 || !strings.Contains(out.String(), "chmod 600") {
			t.Fatalf("expected chmod 600 failure, exit=%d out=%s", exit, out.String())
		}
	}
}

func TestHostedUninstallDryRunAndYes(t *testing.T) {
	commandLineOnly(t)
	tmp := t.TempDir()
	t.Setenv("RASTRATA_CONFIG_DIR", filepath.Join(tmp, "config"))
	t.Setenv("RASTRATA_CACHE_DIR", filepath.Join(tmp, "cache"))

	fakeBin := filepath.Join(tmp, "rastrata")
	if err := os.WriteFile(fakeBin, []byte("bin"), 0o755); err != nil {
		t.Fatal(err)
	}
	origExe := lifecycleExecutable
	lifecycleExecutable = func() (string, error) { return fakeBin, nil }
	t.Cleanup(func() { lifecycleExecutable = origExe })

	// Without --yes in non-TTY, refuses safely.
	var out, diag bytes.Buffer
	exit := Runner{Output: &out, Diagnostics: &diag}.Run(context.Background(), []string{"uninstall"})
	if exit != 2 || !strings.Contains(diag.String(), "--yes") {
		t.Fatalf("expected non-TTY refusal, exit=%d diag=%s", exit, diag.String())
	}

	// --dry-run (-n) previews without deleting.
	out.Reset()
	diag.Reset()
	exit = Runner{Output: &out, Diagnostics: &diag}.Run(context.Background(), []string{"uninstall", "-n", "--format", "text"})
	if exit != 0 || !strings.Contains(out.String(), "UNINSTALL PREVIEW") {
		t.Fatalf("uninstall -n failed: exit=%d out=%s diag=%s", exit, out.String(), diag.String())
	}
	if _, err := os.Stat(fakeBin); err != nil {
		t.Fatal("dry-run deleted binary")
	}

	// -y removes the binary cleanly.
	out.Reset()
	diag.Reset()
	exit = Runner{Output: &out, Diagnostics: &diag}.Run(context.Background(), []string{"uninstall", "-y", "--format", "text"})
	if exit != 0 || !strings.Contains(out.String(), "UNINSTALLED") {
		t.Fatalf("uninstall -y failed: exit=%d out=%s diag=%s", exit, out.String(), diag.String())
	}
	if _, err := os.Stat(fakeBin); !os.IsNotExist(err) {
		t.Fatalf("expected binary removed, stat err=%v", err)
	}
}

func TestUnknownFlagSuggestions(t *testing.T) {
	commandLineOnly(t)
	cases := []struct {
		args []string
		want string
	}{
		{[]string{"--update"}, `did you mean "rastrata update"`},
		{[]string{"--login"}, `did you mean "rastrata login"`},
		{[]string{"--formt", "text"}, `did you mean "--format"`},
		{[]string{"login", "--no-browsr"}, `did you mean "--no-browser"`},
		{[]string{"update", "--chck"}, `did you mean "--check"`},
	}
	for _, tc := range cases {
		var out, diag bytes.Buffer
		exit := Runner{Output: &out, Diagnostics: &diag}.Run(context.Background(), tc.args)
		if exit != 2 || !strings.Contains(diag.String(), tc.want) {
			t.Errorf("args %v: exit=%d diag=%q, want substring %q", tc.args, exit, diag.String(), tc.want)
		}
	}
}
