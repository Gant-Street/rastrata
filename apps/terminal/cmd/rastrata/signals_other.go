//go:build !unix

package main

import (
	"errors"
	"syscall"
)

func ignoreSigpipe() {}

func isBrokenPipe(err error) bool {
	// Windows reports ERROR_BROKEN_PIPE (109) or ERROR_NO_DATA (232) on closed pipes.
	return errors.Is(err, syscall.EPIPE) ||
		errors.Is(err, syscall.Errno(109)) ||
		errors.Is(err, syscall.Errno(232))
}
