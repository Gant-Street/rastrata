package cli

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"strings"

	"github.com/Gant-Street/rastrata/apps/terminal/internal/api"
)

// Multi-company consolidation commands.
//
//	rastrata consolidated --as-of YYYY-MM-DD [--from YYYY-MM-DD] [--workspaces slug1,slug2] [--group NAME]
//	rastrata consolidation source|groups|save-group|delete-group
func init() {
	Register(Command{
		Name:    "consolidated",
		Summary: "Compile verified consolidated Profit & Loss and Balance Sheet across connected businesses: consolidated --as-of YYYY-MM-DD [--from YYYY-MM-DD] [--workspaces slug1,slug2] [--group NAME]",
		Run:     runConsolidated,
	})
	RegisterAlias("consolidation source", "consolidation.source")
	RegisterAlias("consolidation compile", "consolidation.compile")
	RegisterAlias("consolidation groups", "consolidation.groups")
	RegisterAlias("consolidation save-group", "consolidation.saveGroup")
	RegisterAlias("consolidation delete-group", "consolidation.deleteGroup")
}

func runConsolidated(r Runner, ctx context.Context, o Options, c *api.Client) int {
	asOf := o.AsOf
	if asOf == "" {
		asOf = o.Flags["as-of"]
	}
	if asOf == "" {
		fmt.Fprintln(r.Diagnostics, "consolidated requires --as-of YYYY-MM-DD")
		return 2
	}
	from := o.Flags["from"]
	if from == "" {
		from = asOf[:4] + "-01-01"
	}
	groupFilter := strings.TrimSpace(o.Flags["group"])
	wsFilter := strings.TrimSpace(o.Flags["workspaces"])

	connections, err := api.LoadConnections(os.Getenv)
	if err != nil {
		fmt.Fprintf(r.Diagnostics, "could not read connected businesses: %v\n", err)
		return 1
	}

	selected := connections
	if wsFilter != "" {
		wanted := map[string]bool{}
		for _, part := range strings.Split(wsFilter, ",") {
			if p := strings.TrimSpace(strings.ToLower(part)); p != "" {
				wanted[p] = true
			}
		}
		var matched []api.Connection
		for _, conn := range connections {
			if wanted[strings.ToLower(conn.WorkspaceID)] ||
				wanted[strings.ToLower(conn.WorkspaceSlug)] ||
				wanted[strings.ToLower(conn.Alias)] ||
				wanted[strings.ToLower(conn.WorkspaceName)] {
				matched = append(matched, conn)
			}
		}
		selected = matched
	}

	var sources []api.ConsolidationSourceOutput
	if len(selected) == 0 {
		fromCopy := from
		src, err := c.ConsolidationSource(ctx, api.ConsolidationSourceInput{
			From: &fromCopy,
			AsOf: asOf,
		}, "")
		if err != nil {
			fmt.Fprintf(r.Diagnostics, "could not export source snapshot: %v\n", err)
			return 1
		}
		sources = append(sources, src)
	} else {
		for _, conn := range selected {
			client, err := api.New(conn.Endpoint, "local-book", conn.Key)
			if err != nil {
				fmt.Fprintf(r.Diagnostics, "could not open client for %s: %v\n", conn.WorkspaceName, err)
				return 1
			}
			wid := conn.WorkspaceID
			if wid == "" {
				wid = conn.Alias
			}
			if wid == "" {
				wid = conn.WorkspaceSlug
			}
			name := conn.WorkspaceName
			if name == "" {
				name = wid
			}
			fromCopy, widCopy, nameCopy := from, wid, name
			src, err := client.ConsolidationSource(ctx, api.ConsolidationSourceInput{
				From:        &fromCopy,
				AsOf:        asOf,
				WorkspaceID: &widCopy,
				Name:        &nameCopy,
			}, "")
			if err != nil {
				fmt.Fprintf(r.Diagnostics, "could not export snapshot for %s: %v\n", name, err)
				return 1
			}
			sources = append(sources, src)
		}
	}

	var eliminations []api.ConsolidationEliminationRule
	var overrides []api.ConsolidationAccountOverride
	var members []api.ConsolidationGroupMember
	groupName := groupFilter
	if groups, err := c.ConsolidationGroups(ctx, api.ConsolidationGroupsInput{}, ""); err == nil && len(groups.Groups) > 0 {
		chosen := groups.Groups[0]
		if groupFilter != "" {
			for _, g := range groups.Groups {
				if strings.EqualFold(g.Name, groupFilter) || strings.EqualFold(g.ID, groupFilter) {
					chosen = g
					break
				}
			}
		}
		if groupName == "" {
			groupName = chosen.Name
		}
		eliminations = chosen.Eliminations
		overrides = chosen.AccountOverrides
		members = chosen.Members
	}
	if groupName == "" {
		groupName = "Consolidated group"
	}

	groupNameCopy := groupName
	compileIn := api.ConsolidationCompileInput{
		From:      from,
		AsOf:      asOf,
		GroupName: &groupNameCopy,
		Sources:   sources,
	}
	if len(members) > 0 {
		compileIn.Members = &members
	}
	if len(eliminations) > 0 {
		compileIn.Eliminations = &eliminations
	}
	if len(overrides) > 0 {
		compileIn.AccountOverrides = &overrides
	}
	out, err := c.ConsolidationCompile(ctx, compileIn, "")
	if err != nil {
		fmt.Fprintf(r.Diagnostics, "consolidation failed: %v\n", err)
		return 1
	}

	enc := json.NewEncoder(r.Output)
	enc.SetIndent("", "  ")
	if err := enc.Encode(out); err != nil {
		fmt.Fprintf(r.Diagnostics, "encode error: %v\n", err)
		return 1
	}
	return 0
}
