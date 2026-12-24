//go:build !windows

package cli

import (
	"io/fs"
	"os"
)

// replaceExecutable atomically swaps stagedPath over targetPath on POSIX systems.
func replaceExecutable(stagedPath, targetPath string) error {
	if err := os.Chmod(stagedPath, 0o755); err != nil {
		return err
	}
	return os.Rename(stagedPath, targetPath)
}

// removeExecutable deletes targetPath directly on POSIX systems (safe even for a running binary).
func removeExecutable(targetPath string) error {
	return os.Remove(targetPath)
}

// CleanupOldExecutable is a no-op on POSIX systems.
func CleanupOldExecutable() {}

// fileModeTooOpen reports whether a private config file is readable by group or others on Unix.
func fileModeTooOpen(info fs.FileInfo) bool {
	return info.Mode().Perm()&0o077 != 0
}
