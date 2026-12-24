//go:build unix

package main

import (
	"errors"
	"os/signal"
	"syscall"
)

func ignoreSigpipe() {
	signal.Ignore(syscall.SIGPIPE)
}

func isBrokenPipe(err error) bool {
	return errors.Is(err, syscall.EPIPE)
}
