package api

import (
	"path/filepath"
	"testing"
)

func TestDirectoryMatchingNormalizesAndIsCaseInsensitiveOnWindows(t *testing.T) {
	// Windows matching: case-insensitive, handles trailing separators and mixed slashes.
	winCases := []struct {
		folder   string
		ancestor string
		want     bool
	}{
		{`C:\Users\Ada\Books`, `c:\users\ada\books`, true},
		{`C:\Users\Ada\Books\`, `c:\users\ada\books`, true},
		{`c:\users\ada\books\2026\Q1`, `C:\Users\Ada\Books`, true},
		{`C:/Users/Ada/Books/2026`, `c:\users\ada\books\`, true},
		{`C:\Users\Ada\Books`, `C:\`, true},
		{`C:\Users\Ada\Books-old`, `C:\Users\Ada\Books`, false},
		{`D:\Users\Ada\Books`, `C:\Users\Ada\Books`, false},
		{`\\Server\Share\Books\2026`, `\\server\share\books`, true},
		{`\\Server\Share\Books-old`, `\\server\share\books`, false},
		{"", `C:\Users\Ada\Books`, false},
		{`C:\Users\Ada\Books`, "", false},
	}
	for _, tc := range winCases {
		if got := withinOS(tc.folder, tc.ancestor, "windows"); got != tc.want {
			t.Errorf("withinOS(%q, %q, windows) = %v, want %v", tc.folder, tc.ancestor, got, tc.want)
		}
	}

	if !sameDirectoryOS(`C:\Users\Ada\Books\`, `c:\users\ada\books`, "windows") {
		t.Fatal("expected Windows directories differing only in case and trailing slash to match")
	}
	if sameDirectoryOS(`C:\Users\Ada\Books`, `C:\Users\Ada\Other`, "windows") {
		t.Fatal("expected distinct Windows directories not to match")
	}

	// Unix matching: case-sensitive, still cleans trailing separators.
	if !sameDirectoryOS("/work/books/", "/work/books", "linux") {
		t.Fatal("expected Unix trailing slash normalization to match")
	}
	if sameDirectoryOS("/work/Books", "/work/books", "linux") {
		t.Fatal("expected Unix comparison to stay case-sensitive")
	}
	if withinOS("/work/Books/2026", "/work/books", "linux") {
		t.Fatal("expected Unix within to stay case-sensitive")
	}
	if !withinOS("/work/books/2026", "/work/books/", "linux") {
		t.Fatal("expected Unix within to clean trailing slash")
	}
	if withinOS("/work/books-old", "/work/books", "linux") {
		t.Fatal("expected sibling prefix not to match")
	}
}

func TestPutAndRemoveConnectionNormalizeDirectories(t *testing.T) {
	base := filepath.Join(t.TempDir(), "books")
	withSlash := base + string(filepath.Separator)

	conns := PutConnection(nil, Connection{
		Endpoint:  "http://127.0.0.1:4010",
		Directory: withSlash,
		Key:       "rst_0123456789abcdef_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
		KeyID:     "0123456789abcdef",
	})
	conns = PutConnection(conns, Connection{
		Endpoint:  "http://127.0.0.1:4010",
		Directory: base,
		Key:       "rst_fedcba9876543210_BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB",
		KeyID:     "fedcba9876543210",
	})
	if len(conns) != 1 || conns[0].KeyID != "fedcba9876543210" {
		t.Fatalf("expected cleaned directory match to replace local connection, got %+v", conns)
	}

	removed := RemoveConnection(conns, Connection{
		Endpoint:  "http://127.0.0.1:4010",
		Directory: withSlash,
		KeyID:     "fedcba9876543210",
	})
	if len(removed) != 0 {
		t.Fatalf("expected RemoveConnection to match cleaned directory, remaining %+v", removed)
	}
}
