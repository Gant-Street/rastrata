package api

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	stdpath "path"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
)

// The connections file: what `rastrata connect` keeps so that every later command in the same folder works with no variable set. It holds, for each folder a person connected
// from, the address of the service, the credential (the key of a hosted workspace's agent, rsa_..., or a token of this computer's own service, rst_...) and what to call it.
// It is in the person's configuration folder, private to them (0600 in a 0700 folder), written whole and renamed into place, and it is refused if anyone else can read it,
// as the owner key file is. A credential in it goes only to the address it was made for.
//
// RASTRATA_TOKEN and RASTRATA_OWNER_KEY_FILE still win: a person or a secrets manager that sets one is obeyed.

// ConfigDirVariable names the environment variable that moves the folder the connections file is in (a test, a sandbox with no home folder).
const ConfigDirVariable = "RASTRATA_CONFIG_DIR"

const connectionsVersion = 1

// Connection is one folder's way to a book.
type Connection struct {
	// Endpoint is the service's origin, as Client.Endpoint has it.
	Endpoint string `json:"endpoint"`
	// Directory is the folder `rastrata connect` was run in: commands run in it, or under it, use this connection.
	Directory string `json:"directory"`
	// Key is the credential. It is never printed.
	Key string `json:"key"`
	// KeyID is its public identifier, as the Agents page and the trail show it.
	KeyID         string `json:"keyId,omitempty"`
	Name          string `json:"name,omitempty"`
	WorkspaceID   string `json:"workspace,omitempty"`
	WorkspaceName string `json:"workspaceName,omitempty"`
	WorkspaceSlug string `json:"workspaceSlug,omitempty"`
	Alias         string `json:"alias,omitempty"`
	ConnectedAt   string `json:"connectedAt"`
	ExpiresAt     string `json:"expiresAt,omitempty"`
}

// SlugifyWorkspace converts a workspace name into a lowercase CLI selector slug.
func SlugifyWorkspace(name string) string {
	var b strings.Builder
	lastHyphen := false
	for _, r := range strings.ToLower(strings.TrimSpace(name)) {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') {
			b.WriteRune(r)
			lastHyphen = false
		} else if b.Len() > 0 && !lastHyphen {
			b.WriteByte('-')
			lastHyphen = true
		}
		if b.Len() >= 48 {
			break
		}
	}
	return strings.TrimRight(b.String(), "-")
}

// SelectorOf returns the primary short name a person passes to --workspace for this connection.
func (c Connection) SelectorOf() string {
	if c.Alias != "" {
		return c.Alias
	}
	if c.WorkspaceSlug != "" {
		return c.WorkspaceSlug
	}
	if slug := SlugifyWorkspace(c.WorkspaceName); slug != "" {
		return slug
	}
	if c.WorkspaceID != "" {
		return c.WorkspaceID
	}
	return c.Directory
}

type connectionsFile struct {
	Version     int          `json:"version"`
	Connections []Connection `json:"connections"`
}

// ConnectionsPath is where the connections file is: RASTRATA_CONFIG_DIR if set, else the person's configuration folder.
func ConnectionsPath(getenv func(string) string) (string, error) {
	if directory := getenv(ConfigDirVariable); directory != "" {
		return filepath.Join(directory, "connections.json"), nil
	}
	directory, err := os.UserConfigDir()
	if err != nil {
		return "", errors.New("this computer has no configuration folder for you; set " + ConfigDirVariable + " to a private folder")
	}
	return filepath.Join(directory, "rastrata", "connections.json"), nil
}

// LoadConnections reads the file. A file that is not there is no connections; one that others can read, or that is not what this command wrote, is an error that names it
// and never quotes it.
func LoadConnections(getenv func(string) string) ([]Connection, error) {
	path, err := ConnectionsPath(getenv)
	if err != nil {
		return nil, err
	}
	info, err := os.Stat(path)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("the connections file %s cannot be read: %s", path, describeFileError(err))
	}
	if !info.Mode().IsRegular() {
		return nil, fmt.Errorf("the connections file %s must be a regular file", path)
	}
	if err := checkPrivateFile(path, info, "connections file"); err != nil {
		return nil, err
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, fmt.Errorf("the connections file %s cannot be read: %s", path, describeFileError(err))
	}
	var file connectionsFile
	if err := json.Unmarshal(raw, &file); err != nil || file.Version != connectionsVersion {
		return nil, fmt.Errorf("the connections file %s is not one this version of rastrata wrote; move it away and run rastrata connect again", path)
	}
	kept := make([]Connection, 0, len(file.Connections))
	for _, connection := range file.Connections {
		// Anything that is not a credential this command keeps, for an address it talks to, is not a connection.
		if connection.Directory == "" || connection.Endpoint == "" || !(IsAgentKey(connection.Key) || tokenPattern.MatchString(connection.Key)) {
			continue
		}
		kept = append(kept, connection)
	}
	return kept, nil
}

// SaveConnections writes the file whole: to a private temporary file beside it, then renamed into place, so that a command that reads it never sees half of it.
func SaveConnections(getenv func(string) string, connections []Connection) error {
	path, err := ConnectionsPath(getenv)
	if err != nil {
		return err
	}
	directory := filepath.Dir(path)
	if err := os.MkdirAll(directory, 0o700); err != nil {
		return fmt.Errorf("the folder %s cannot be made: %s", directory, describeFileError(err))
	}
	if connections == nil {
		connections = []Connection{}
	}
	raw, err := json.MarshalIndent(connectionsFile{Version: connectionsVersion, Connections: connections}, "", "  ")
	if err != nil {
		return err
	}
	temporary, err := os.CreateTemp(directory, ".connections-*")
	if err != nil {
		return fmt.Errorf("the connections file %s cannot be written: %s", path, describeFileError(err))
	}
	name := temporary.Name()
	defer os.Remove(name)
	err = temporary.Chmod(0o600)
	if err == nil {
		_, err = temporary.Write(append(raw, '\n'))
	}
	if err == nil {
		err = temporary.Sync()
	}
	if closeErr := temporary.Close(); err == nil {
		err = closeErr
	}
	if err == nil {
		err = os.Rename(name, path)
	}
	if err != nil {
		return fmt.Errorf("the connections file %s cannot be written: %s", path, describeFileError(err))
	}
	return nil
}

// PutConnection adds a connection. For hosted workspaces (WorkspaceID != ""), connections are keyed
// by (Endpoint, WorkspaceID) so connecting a second LLC from the same directory never overwrites the
// first. For local non-workspace connections, it replaces any previous entry for the same folder and
// endpoint. If an alias is explicitly set, any earlier connection on the same endpoint drops that alias.
func PutConnection(connections []Connection, added Connection) []Connection {
	kept := make([]Connection, 0, len(connections)+1)
	for _, connection := range connections {
		if added.WorkspaceID != "" && connection.WorkspaceID != "" {
			if connection.Endpoint == added.Endpoint && connection.WorkspaceID == added.WorkspaceID {
				continue
			}
		} else if SameDirectory(connection.Directory, added.Directory) && connection.Endpoint == added.Endpoint && connection.WorkspaceID == added.WorkspaceID {
			continue
		}
		if added.Alias != "" && connection.Endpoint == added.Endpoint && strings.EqualFold(connection.Alias, added.Alias) {
			connection.Alias = ""
		}
		kept = append(kept, connection)
	}
	return append(kept, added)
}

func matchesSelector(connection Connection, selector string) bool {
	s := strings.TrimSpace(selector)
	if s == "" {
		return false
	}
	if connection.Alias != "" && strings.EqualFold(connection.Alias, s) {
		return true
	}
	if connection.WorkspaceSlug != "" && strings.EqualFold(connection.WorkspaceSlug, s) {
		return true
	}
	if connection.WorkspaceID != "" && strings.EqualFold(connection.WorkspaceID, s) {
		return true
	}
	if connection.WorkspaceName != "" {
		if strings.EqualFold(connection.WorkspaceName, s) {
			return true
		}
		if slug := SlugifyWorkspace(connection.WorkspaceName); slug != "" && strings.EqualFold(slug, s) {
			return true
		}
	}
	return false
}

func formatAvailableWorkspaces(connections []Connection) string {
	labels := make([]string, 0, len(connections))
	for _, c := range connections {
		label := c.SelectorOf()
		if c.WorkspaceName != "" && !strings.EqualFold(label, c.WorkspaceName) {
			label = label + " (" + c.WorkspaceName + ")"
		}
		labels = append(labels, label)
	}
	sort.Strings(labels)
	return strings.Join(labels, ", ")
}

// ResolveConnection selects a single connection for a command, failing closed whenever multiple
// workspaces could match rather than silently picking the most recent one.
func ResolveConnection(connections []Connection, folder, endpoint, selector string, anywhere bool) (*Connection, error) {
	var candidates []Connection
	for _, connection := range connections {
		if endpoint == "" || connection.Endpoint == endpoint {
			candidates = append(candidates, connection)
		}
	}
	if len(candidates) == 0 {
		if selector != "" {
			return nil, fmt.Errorf("no connected business matches %q; run rastrata workspaces to see connected businesses", selector)
		}
		return nil, nil
	}
	if strings.TrimSpace(selector) != "" {
		var matched []Connection
		for _, c := range candidates {
			if matchesSelector(c, selector) {
				matched = append(matched, c)
			}
		}
		switch len(matched) {
		case 0:
			return nil, fmt.Errorf("no connected business matches %q (connected: %s)", selector, formatAvailableWorkspaces(candidates))
		case 1:
			chosen := matched[0]
			return &chosen, nil
		default:
			return nil, fmt.Errorf("multiple connected businesses match %q (%s); pass the business ID or set an --alias with rastrata login or rastrata connect", selector, formatAvailableWorkspaces(matched))
		}
	}

	// No explicit selector: check directory matches first (deepest ancestor wins).
	bestLen := -1
	var inFolder []Connection
	for _, candidate := range candidates {
		if !within(folder, candidate.Directory) {
			continue
		}
		dirLen := len(cleanDirForOS(candidate.Directory, runtime.GOOS))
		if dirLen > bestLen {
			bestLen = dirLen
			inFolder = []Connection{candidate}
		} else if dirLen == bestLen {
			inFolder = append(inFolder, candidate)
		}
	}
	if len(inFolder) == 1 {
		chosen := inFolder[0]
		return &chosen, nil
	}
	if len(inFolder) > 1 {
		return nil, fmt.Errorf("multiple businesses are connected in this folder (%s); pass --workspace <slug> or set RASTRATA_WORKSPACE", formatAvailableWorkspaces(inFolder))
	}
	if !anywhere {
		return nil, nil
	}
	if len(candidates) == 1 {
		chosen := candidates[0]
		return &chosen, nil
	}
	return nil, fmt.Errorf("multiple businesses are connected (%s); pass --workspace <slug> or set RASTRATA_WORKSPACE", formatAvailableWorkspaces(candidates))
}

// RemoveConnection removes matching connections (by selector, or exact WorkspaceID+Endpoint+Directory).
func RemoveConnection(connections []Connection, target Connection) []Connection {
	kept := make([]Connection, 0, len(connections))
	for _, c := range connections {
		if c.Endpoint == target.Endpoint && SameDirectory(c.Directory, target.Directory) && c.WorkspaceID == target.WorkspaceID && c.KeyID == target.KeyID {
			continue
		}
		kept = append(kept, c)
	}
	return kept
}

func cleanDirForOS(dir, goos string) string {
	if dir == "" {
		return ""
	}
	if goos == "windows" {
		unc := strings.HasPrefix(dir, `\\`) || strings.HasPrefix(dir, "//")
		cleaned := stdpath.Clean(strings.ReplaceAll(dir, `\`, "/"))
		cleaned = strings.ReplaceAll(cleaned, "/", `\`)
		if unc && strings.HasPrefix(cleaned, `\`) && !strings.HasPrefix(cleaned, `\\`) {
			cleaned = `\` + cleaned
		}
		if len(cleaned) == 2 && cleaned[1] == ':' {
			return cleaned + `\`
		}
		return cleaned
	}
	return stdpath.Clean(dir)
}

func sameDirectoryOS(a, b, goos string) bool {
	if a == "" || b == "" {
		return a == b
	}
	ca, cb := cleanDirForOS(a, goos), cleanDirForOS(b, goos)
	if goos == "windows" {
		return strings.EqualFold(ca, cb)
	}
	return ca == cb
}

// SameDirectory reports whether two folder paths name the same directory after filepath.Clean.
// On Windows, comparisons are case-insensitive.
func SameDirectory(a, b string) bool {
	return sameDirectoryOS(a, b, runtime.GOOS)
}

func withinOS(folder, ancestor, goos string) bool {
	if folder == "" || ancestor == "" {
		return false
	}
	f, a := cleanDirForOS(folder, goos), cleanDirForOS(ancestor, goos)
	if goos == "windows" {
		if strings.EqualFold(f, a) {
			return true
		}
		prefix := a
		if !strings.HasSuffix(prefix, `\`) {
			prefix += `\`
		}
		return len(f) >= len(prefix) && strings.EqualFold(f[:len(prefix)], prefix)
	}
	if f == a {
		return true
	}
	prefix := a
	if !strings.HasSuffix(prefix, "/") {
		prefix += "/"
	}
	return strings.HasPrefix(f, prefix)
}

// within says whether a folder is another or is under it.
func within(folder, ancestor string) bool {
	return withinOS(folder, ancestor, runtime.GOOS)
}

// FindConnection chooses the connection for a command run in `folder`: the one made in that folder or in the nearest folder above it. `endpoint`, when not empty, is the
// address the person named (RASTRATA_API_URL or --endpoint): only a connection to it is used, so a credential never goes to an address it was not made for. When no folder
// above matches and `anywhere` is set, the connection made last is used: the command line on its own has nowhere else to look, and a person with one workspace should not
// have to be in a particular folder.
func FindConnection(connections []Connection, folder, endpoint string, anywhere bool) *Connection {
	var candidates []Connection
	for _, connection := range connections {
		if endpoint == "" || connection.Endpoint == endpoint {
			candidates = append(candidates, connection)
		}
	}
	var best *Connection
	bestLen := -1
	for index := range candidates {
		candidate := &candidates[index]
		if !within(folder, candidate.Directory) {
			continue
		}
		candLen := len(cleanDirForOS(candidate.Directory, runtime.GOOS))
		if best == nil || candLen > bestLen || (candLen == bestLen && candidate.ConnectedAt > best.ConnectedAt) {
			best = candidate
			bestLen = candLen
		}
	}
	if best != nil || !anywhere || len(candidates) == 0 {
		return best
	}
	sort.SliceStable(candidates, func(i, j int) bool { return candidates[i].ConnectedAt > candidates[j].ConnectedAt })
	return &candidates[0]
}
