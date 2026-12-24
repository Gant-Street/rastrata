package main

import (
	"context"
	"os"
	"os/signal"
	"sync/atomic"
	"syscall"

	"github.com/Gant-Street/rastrata/apps/terminal/internal/api"
	"github.com/Gant-Street/rastrata/apps/terminal/internal/cli"
	"github.com/Gant-Street/rastrata/apps/terminal/internal/tui"
)

type epipeWriter struct {
	file   *os.File
	broken atomic.Bool
}

func (w *epipeWriter) Fd() uintptr {
	return w.file.Fd()
}

func (w *epipeWriter) Read(p []byte) (int, error) {
	return w.file.Read(p)
}

func (w *epipeWriter) Close() error {
	return w.file.Close()
}

func (w *epipeWriter) Write(p []byte) (int, error) {
	if w.broken.Load() {
		return len(p), nil
	}
	n, err := w.file.Write(p)
	if err != nil && isBrokenPipe(err) {
		w.broken.Store(true)
		return len(p), nil
	}
	return n, err
}

func main() {
	if relayed, code := cli.RunPluginSandboxRelay(os.Args[1:]); relayed {
		os.Exit(code)
	}
	ignoreSigpipe()
	cli.CleanupOldExecutable()

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	var sigExit atomic.Int32
	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, os.Interrupt, syscall.SIGTERM)
	go func() {
		sig, ok := <-sigCh
		if !ok {
			return
		}
		if sig == os.Interrupt {
			sigExit.Store(130)
		} else {
			sigExit.Store(143)
		}
		// Reset handler so a second Ctrl-C terminates immediately.
		signal.Stop(sigCh)
		cancel()
	}()
	defer func() {
		signal.Stop(sigCh)
		close(sigCh)
	}()

	stdout := &epipeWriter{file: os.Stdout}
	runner := cli.Runner{
		Input:       os.Stdin,
		Output:      stdout,
		Diagnostics: os.Stderr,
		TUI: func(client *api.Client) error {
			return tui.Run(ctx, client)
		},
		TUIWithOptions: func(client *api.Client, opts cli.TUIRunOptions) error {
			return tui.RunWithOptions(ctx, client, tui.Options{
				ReloadClient:  opts.ReloadClient,
				BusinessName:  opts.BusinessName,
				NoColor:       opts.NoColor,
				NoConnections: opts.NoConnections,
			})
		},
	}

	code := runner.Run(ctx, os.Args[1:])
	if sigCode := sigExit.Load(); sigCode != 0 && (code != 0 || ctx.Err() != nil) {
		os.Exit(int(sigCode))
	}
	os.Exit(code)
}
