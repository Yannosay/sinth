import { SinthError } from "../compiler/diagnostics";
import { Commands } from "./command";

export const SHELLS = ["bash", "zsh", "fish", "powershell"] as const;

type Words = [name: string, options: string[]][];

function wordsOf(commands: Commands): Words {
  return Object.entries(commands).map(([name, command]) => [name, [...Object.entries(command.flags).map(([flag, spec]) => `--${spec.on ? "no-" : ""}${flag}`), "--help"]]);
}

function bash(words: Words): string {
  return `_sinth() {
  local word="\${COMP_WORDS[COMP_CWORD]}"
  if [ "$COMP_CWORD" -eq 1 ]; then
    COMPREPLY=($(compgen -W "${words.map(([name]) => name).join(" ")} help version" -- "$word"))
    return
  fi
  case "\${COMP_WORDS[1]}" in
${words.map(([name, options]) => `    ${name}) [[ "$word" == -* ]] && COMPREPLY=($(compgen -W "${options.join(" ")}" -- "$word")) ;;`).join("\n")}
    help) COMPREPLY=($(compgen -W "${words.map(([name]) => name).join(" ")}" -- "$word")) ;;
  esac
}
complete -o default -F _sinth sinth
`;
}

function zsh(commands: Commands, words: Words): string {
  const quote = (text: string): string => text.replace(/[\\:]/g, "\\$&").replace(/'/g, "'\\''");
  return `#compdef sinth
_sinth() {
  if (( CURRENT == 2 )); then
    local -a names
    names=(${Object.entries(commands).map(([name, command]) => `'${name}:${quote(command.summary)}'`).join(" ")})
    _describe 'command' names
    return
  fi
  case "$words[2]" in
${words.map(([name, options]) => `    ${name}) if [[ "$PREFIX" == -* ]]; then compadd -- ${options.join(" ")}; else _files; fi ;;`).join("\n")}
    help) compadd -- ${words.map(([name]) => name).join(" ")} ;;
  esac
}
compdef _sinth sinth
`;
}

function fish(commands: Commands): string {
  const quote = (text: string): string => `'${text.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
  return Object.entries(commands).flatMap(([name, command]) => [
    `complete -c sinth -n __fish_use_subcommand -a ${name} -d ${quote(command.summary)}`,
    ...Object.entries(command.flags).map(([flag, spec]) => `complete -c sinth -n "__fish_seen_subcommand_from ${name}" -l ${spec.on ? "no-" : ""}${flag}${spec.alias ? ` -s ${spec.alias}` : ""} -d ${quote(spec.description)}`),
  ]).join("\n") + "\n";
}

function powershell(words: Words): string {
  return `Register-ArgumentCompleter -Native -CommandName sinth -ScriptBlock {
  param($word, $line, $position)
  $options = @{
${words.map(([name, options]) => `    '${name}' = @(${options.map(o => `'${o}'`).join(", ")})`).join("\n")}
  }
  $parts = @($line.CommandElements | Select-Object -Skip 1 | ForEach-Object { $_.ToString() })
  $first = $parts.Count -eq 0 -or ($parts.Count -eq 1 -and $word)
  $names = if ($first) { @($options.Keys) + 'help', 'version' | Sort-Object } elseif ($word -like '-*') { $options[$parts[0]] } else { @() }
  $names | Where-Object { $_ -like "$word*" } | ForEach-Object { [System.Management.Automation.CompletionResult]::new($_, $_, 'ParameterValue', $_) }
}
`;
}

export function completionScript(shell: string | undefined, commands: Commands): string {
  const words = wordsOf(commands);
  switch (shell) {
    case "bash": return bash(words);
    case "zsh": return zsh(commands, words);
    case "fish": return fish(commands);
    case "powershell": return powershell(words);
    default: throw new SinthError("E1200", shell ? `Unknown shell '${shell}'` : "For which shell?", undefined, `Write: sinth completion ${SHELLS.join(" | ")}`);
  }
}
