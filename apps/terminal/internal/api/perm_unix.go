//go:build unix

package api

import (
	"fmt"
	"io/fs"
)

// IsPrivateFile reports whether info grants no permissions to group or other users.
func IsPrivateFile(info fs.FileInfo) bool {
	return info.Mode().Perm()&0o077 == 0
}

// CheckPrivateFile returns an error naming path when other users can access it.
func CheckPrivateFile(path string, info fs.FileInfo, label string) error {
	if !IsPrivateFile(info) {
		return fmt.Errorf("the %s %s must be private to you (chmod 600)", label, path)
	}
	return nil
}

func isPrivateFile(info fs.FileInfo) bool { return IsPrivateFile(info) }

func checkPrivateFile(path string, info fs.FileInfo, label string) error {
	return CheckPrivateFile(path, info, label)
}
