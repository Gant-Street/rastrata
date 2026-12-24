//go:build windows

package api

import "io/fs"

// IsPrivateFile returns true on Windows, where Go synthesizes POSIX 0666/0777 mode bits
// from NTFS ACLs rather than Unix group/other permissions.
func IsPrivateFile(fs.FileInfo) bool { return true }

// CheckPrivateFile skips POSIX group/other permission checks on Windows.
func CheckPrivateFile(string, fs.FileInfo, string) error { return nil }

func isPrivateFile(info fs.FileInfo) bool { return IsPrivateFile(info) }

func checkPrivateFile(path string, info fs.FileInfo, label string) error {
	return CheckPrivateFile(path, info, label)
}
