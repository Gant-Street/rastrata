//go:build windows

package api

// syncDirectory is a no-op on Windows, where opening a directory for fsync fails with ERROR_ACCESS_DENIED.
func syncDirectory(string) error {
	return nil
}
