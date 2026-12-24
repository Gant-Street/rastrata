package cli

import (
	"context"
	"fmt"
	"sort"
	"strings"

	"github.com/Gant-Street/rastrata/apps/terminal/internal/api"
	"github.com/Gant-Street/rastrata/apps/terminal/internal/buildinfo"
)

func init() {
	Register(Command{
		Name:    "completion",
		Offline: true,
		Summary: "Generate shell completion scripts: completion bash|zsh|fish|powershell",
		Run:     runCompletion,
	})
}

type completionData struct {
	TopLevel    []string
	Subcommands map[string][]string
	GlobalFlags []string
}

func collectCompletionData() completionData {
	top := visibleTopLevelNames()
	subs := map[string][]string{}
	for _, name := range top {
		if !isVisibleGroup(name) {
			continue
		}
		items := groupSubcommands(name)
		if len(items) == 0 {
			continue
		}
		verbs := make([]string, 0, len(items))
		seen := map[string]bool{}
		for _, it := range items {
			verb, _, _ := strings.Cut(it[0], " ")
			if verb != "" && !seen[verb] {
				seen[verb] = true
				verbs = append(verbs, verb)
			}
		}
		sort.Strings(verbs)
		if len(verbs) > 0 {
			subs[name] = verbs
		}
	}
	subs["completion"] = []string{"bash", "zsh", "fish", "powershell"}

	flags := []string{
		"--workspace", "-w",
		"--format", "-f",
		"--json",
		"--endpoint",
		"--input",
		"--as-of",
		"--revision",
		"--operation-id",
		"--request-dir",
		"--no-color",
		"--verbose",
		"--quiet", "-q",
		"--help", "-h",
		"--version", "-v",
	}
	if !buildinfo.CommandLineOnly() {
		flags = append(flags, "--book")
	}
	return completionData{
		TopLevel:    top,
		Subcommands: subs,
		GlobalFlags: flags,
	}
}

func runCompletion(r Runner, _ context.Context, o Options, _ *api.Client) int {
	const usage = "completion bash|zsh|fish|powershell"
	if len(o.Args) != 2 || len(o.Flags) > 0 {
		return r.localError(o, "usage_error", "Choose a shell (bash, zsh, fish, or powershell). Use "+usage, 2)
	}
	data := collectCompletionData()
	switch strings.ToLower(strings.TrimSpace(o.Args[1])) {
	case "bash":
		fmt.Fprint(r.Output, renderBashCompletion(data))
	case "zsh":
		fmt.Fprint(r.Output, renderZshCompletion(data))
	case "fish":
		fmt.Fprint(r.Output, renderFishCompletion(data))
	case "powershell", "pwsh":
		fmt.Fprint(r.Output, renderPowerShellCompletion(data))
	default:
		return r.localError(o, "usage_error", "Unsupported shell "+o.Args[1]+". Use "+usage, 2)
	}
	return 0
}

func renderBashCompletion(data completionData) string {
	var b strings.Builder
	b.WriteString("# bash completion for rastrata\n")
	b.WriteString("_rastrata_completions() {\n")
	b.WriteString("  local cur prev cmd\n")
	b.WriteString("  cur=\"${COMP_WORDS[COMP_CWORD]}\"\n")
	b.WriteString("  prev=\"${COMP_WORDS[COMP_CWORD-1]}\"\n")
	b.WriteString("  cmd=\"${COMP_WORDS[1]}\"\n")
	b.WriteString("  local top=\"" + strings.Join(data.TopLevel, " ") + "\"\n")
	b.WriteString("  local flags=\"" + strings.Join(data.GlobalFlags, " ") + "\"\n\n")
	b.WriteString("  case \"$prev\" in\n")
	b.WriteString("    --format|-f) COMPREPLY=( $(compgen -W \"text json csv\" -- \"$cur\") ); return 0 ;;\n")
	b.WriteString("  esac\n\n")
	b.WriteString("  if [[ \"$cur\" == -* ]]; then\n")
	b.WriteString("    COMPREPLY=( $(compgen -W \"$flags\" -- \"$cur\") )\n")
	b.WriteString("    return 0\n")
	b.WriteString("  fi\n\n")
	b.WriteString("  if [[ $COMP_CWORD -eq 1 ]]; then\n")
	b.WriteString("    COMPREPLY=( $(compgen -W \"$top\" -- \"$cur\") )\n")
	b.WriteString("    return 0\n")
	b.WriteString("  fi\n\n")
	b.WriteString("  if [[ $COMP_CWORD -eq 2 ]]; then\n")
	b.WriteString("    case \"$cmd\" in\n")
	groups := make([]string, 0, len(data.Subcommands))
	for g := range data.Subcommands {
		groups = append(groups, g)
	}
	sort.Strings(groups)
	for _, g := range groups {
		b.WriteString("      " + g + ") COMPREPLY=( $(compgen -W \"" + strings.Join(data.Subcommands[g], " ") + "\" -- \"$cur\") ); return 0 ;;\n")
	}
	b.WriteString("    esac\n")
	b.WriteString("  fi\n")
	b.WriteString("}\n")
	b.WriteString("complete -F _rastrata_completions rastrata\n")
	return b.String()
}

func renderZshCompletion(data completionData) string {
	var b strings.Builder
	b.WriteString("#compdef rastrata\n\n")
	b.WriteString("_rastrata() {\n")
	b.WriteString("  local -a commands subcommands global_flags\n")
	b.WriteString("  commands=(\n")
	for _, cmd := range data.TopLevel {
		desc := "Rastrata command"
		if spec, ok := groupSpecs[cmd]; ok {
			desc = firstSentence(spec.Summary, 64)
		} else if spec, ok := builtinHelpSpecs[cmd]; ok {
			desc = firstSentence(spec.Summary, 64)
		} else if registered, ok := commands[cmd]; ok {
			desc = firstSentence(registered.Summary, 64)
		}
		desc = strings.ReplaceAll(desc, "'", "'\\''")
		desc = strings.ReplaceAll(desc, ":", "\\:")
		b.WriteString(fmt.Sprintf("    '%s:%s'\n", cmd, desc))
	}
	b.WriteString("  )\n\n")
	b.WriteString("  global_flags=(\n")
	for _, f := range data.GlobalFlags {
		b.WriteString(fmt.Sprintf("    '%s'\n", f))
	}
	b.WriteString("  )\n\n")
	b.WriteString("  if (( CURRENT == 2 )); then\n")
	b.WriteString("    _describe -t commands 'rastrata command' commands\n")
	b.WriteString("    return\n")
	b.WriteString("  fi\n\n")
	b.WriteString("  if [[ ${words[CURRENT]} == -* ]]; then\n")
	b.WriteString("    _describe -t options 'option' global_flags\n")
	b.WriteString("    return\n")
	b.WriteString("  fi\n\n")
	b.WriteString("  if (( CURRENT == 3 )); then\n")
	b.WriteString("    case ${words[2]} in\n")
	groups := make([]string, 0, len(data.Subcommands))
	for g := range data.Subcommands {
		groups = append(groups, g)
	}
	sort.Strings(groups)
	for _, g := range groups {
		quoted := make([]string, 0, len(data.Subcommands[g]))
		for _, v := range data.Subcommands[g] {
			quoted = append(quoted, "'"+v+"'")
		}
		b.WriteString(fmt.Sprintf("      %s) subcommands=(%s); _describe -t subcommands '%s subcommand' subcommands ;;\n", g, strings.Join(quoted, " "), g))
	}
	b.WriteString("    esac\n")
	b.WriteString("  fi\n")
	b.WriteString("}\n\n")
	b.WriteString("compdef _rastrata rastrata\n")
	return b.String()
}

func renderFishCompletion(data completionData) string {
	var b strings.Builder
	b.WriteString("# fish completion for rastrata\n")
	b.WriteString("complete -c rastrata -f\n")
	for _, cmd := range data.TopLevel {
		desc := ""
		if spec, ok := groupSpecs[cmd]; ok {
			desc = firstSentence(spec.Summary, 64)
		} else if spec, ok := builtinHelpSpecs[cmd]; ok {
			desc = firstSentence(spec.Summary, 64)
		}
		desc = strings.ReplaceAll(desc, "'", "\\'")
		if desc != "" {
			b.WriteString(fmt.Sprintf("complete -c rastrata -n '__fish_use_subcommand' -a '%s' -d '%s'\n", cmd, desc))
		} else {
			b.WriteString(fmt.Sprintf("complete -c rastrata -n '__fish_use_subcommand' -a '%s'\n", cmd))
		}
	}
	groups := make([]string, 0, len(data.Subcommands))
	for g := range data.Subcommands {
		groups = append(groups, g)
	}
	sort.Strings(groups)
	for _, g := range groups {
		for _, sub := range data.Subcommands[g] {
			b.WriteString(fmt.Sprintf("complete -c rastrata -n '__fish_seen_subcommand_from %s' -a '%s'\n", g, sub))
		}
	}
	b.WriteString("complete -c rastrata -s w -l workspace -r -d 'Select a connected business'\n")
	b.WriteString("complete -c rastrata -s f -l format -r -a 'text json csv' -d 'Output format'\n")
	b.WriteString("complete -c rastrata -l json -d 'Explicit JSON envelope on stdout'\n")
	b.WriteString("complete -c rastrata -l no-color -d 'Disable ANSI styling'\n")
	b.WriteString("complete -c rastrata -l verbose -d 'Show detailed diagnostics'\n")
	b.WriteString("complete -c rastrata -s q -l quiet -d 'Suppress non-essential diagnostics'\n")
	b.WriteString("complete -c rastrata -s h -l help -d 'Show help'\n")
	b.WriteString("complete -c rastrata -s v -l version -d 'Print version'\n")
	return b.String()
}

func renderPowerShellCompletion(data completionData) string {
	var b strings.Builder
	b.WriteString("# PowerShell completion for rastrata\n")
	b.WriteString("Register-ArgumentCompleter -Native -CommandName rastrata -ScriptBlock {\n")
	b.WriteString("  param($wordToComplete, $commandAst, $cursorPosition)\n")
	b.WriteString("  $tokens = $commandAst.CommandElements | ForEach-Object { $_.Extent.Text }\n")
	quotedTop := make([]string, 0, len(data.TopLevel))
	for _, c := range data.TopLevel {
		quotedTop = append(quotedTop, "'"+c+"'")
	}
	quotedFlags := make([]string, 0, len(data.GlobalFlags))
	for _, f := range data.GlobalFlags {
		quotedFlags = append(quotedFlags, "'"+f+"'")
	}
	b.WriteString("  $top = @(" + strings.Join(quotedTop, ", ") + ")\n")
	b.WriteString("  $flags = @(" + strings.Join(quotedFlags, ", ") + ")\n")
	b.WriteString("  $subs = @{\n")
	groups := make([]string, 0, len(data.Subcommands))
	for g := range data.Subcommands {
		groups = append(groups, g)
	}
	sort.Strings(groups)
	for _, g := range groups {
		quoted := make([]string, 0, len(data.Subcommands[g]))
		for _, v := range data.Subcommands[g] {
			quoted = append(quoted, "'"+v+"'")
		}
		b.WriteString(fmt.Sprintf("    '%s' = @(%s)\n", g, strings.Join(quoted, ", ")))
	}
	b.WriteString("  }\n")
	b.WriteString("  if ($wordToComplete -like '-*') {\n")
	b.WriteString("    $flags | Where-Object { $_ -like \"$wordToComplete*\" } | ForEach-Object { [System.Management.Automation.CompletionResult]::new($_, $_, 'ParameterName', $_) }\n")
	b.WriteString("    return\n")
	b.WriteString("  }\n")
	b.WriteString("  if ($tokens.Count -le 2) {\n")
	b.WriteString("    $top | Where-Object { $_ -like \"$wordToComplete*\" } | ForEach-Object { [System.Management.Automation.CompletionResult]::new($_, $_, 'ParameterValue', $_) }\n")
	b.WriteString("    return\n")
	b.WriteString("  }\n")
	b.WriteString("  $group = $tokens[1]\n")
	b.WriteString("  if ($subs.ContainsKey($group)) {\n")
	b.WriteString("    $subs[$group] | Where-Object { $_ -like \"$wordToComplete*\" } | ForEach-Object { [System.Management.Automation.CompletionResult]::new($_, $_, 'ParameterValue', $_) }\n")
	b.WriteString("  }\n")
	b.WriteString("}\n")
	return b.String()
}
