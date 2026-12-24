//go:build windows

package cli

import (
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

// replaceExecutable uses the Windows-safe rename-active-then-swap pattern:
// Windows forbids overwriting or deleting a running .exe, but permits renaming it.
func replaceExecutable(stagedPath, targetPath string) error {
	oldPath := targetPath + ".old"
	_ = os.Remove(oldPath)
	if err := os.Rename(targetPath, oldPath); err != nil {
		return err
	}
	if err := os.Rename(stagedPath, targetPath); err != nil {
		// Roll back so the user is never left without a binary.
		_ = os.Rename(oldPath, targetPath)
		return err
	}
	// Best-effort cleanup; if still locked by the running process, CleanupOldExecutable removes it next run.
	_ = os.Remove(oldPath)
	return nil
}

// removeExecutable renames the running Windows .exe aside and schedules detached deletion after exit.
func removeExecutable(targetPath string) error {
	if err := os.Remove(targetPath); err == nil {
		return nil
	}
	oldPath := targetPath + ".old"
	_ = os.Remove(oldPath)
	if err := os.Rename(targetPath, oldPath); err != nil {
		return err
	}
	// Schedule asynchronous deletion once this process exits.
	cmd := exec.Command("cmd.exe", "/C", "ping 127.0.0.1 -n 2 > nul && del /F /Q "+quoteWindowsArg(oldPath))
	_ = cmd.Start()
	return nil
}

func quoteWindowsArg(s string) string {
	return `"` + strings.ReplaceAll(s, `"`, `""`) + `"`
}

// CleanupOldExecutable removes a leftover .old executable left behind by a prior Windows self-update.
func CleanupOldExecutable() {
	exe, err := os.Executable()
	if err != nil {
		return
	}
	if resolved, err := filepath.EvalSymlinks(exe); err == nil {
		exe = resolved
	}
	_ = os.Remove(exe + ".old")
}

// fileModeTooOpen returns false on Windows, where POSIX mode bits do not reflect ACLs.
func fileModeTooOpen(_ fs.FileInfo) bool {
	return false
}
