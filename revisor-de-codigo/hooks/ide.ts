import type { EngineInterface } from 'claude-code'
import type { Contexto } from './armazem.ts'
import type { Ide } from './ides.ts'
import type { Resultado } from './revisao.ts'

type Motor = EngineInterface

// Pede à IDE escolhida, ou à que já está aberta, para mostrar o arquivo.
// Os caminhos chegam por variáveis de ambiente, nunca dentro do script.
export const SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
$vscode = '^(Code|Code - Insiders|Cursor|Windsurf|Trae|Trae CN|VSCodium|Kiro|Antigravity|Antigravity IDE)$'
$jet = '^(idea|webstorm|pycharm|phpstorm|rider|clion|goland|rubymine|rustrover|datagrip|studio)(64)?$'
$outras = '^(devenv|sublime_text|zed)$'
$f = $env:REVISOR_ARQUIVO; $r = $env:REVISOR_RAIZ; $l = $env:REVISOR_LINHA
if ($env:REVISOR_EXE) {
  if (-not (Test-Path -LiteralPath $env:REVISOR_EXE)) { 'SUMIU'; exit }
  $p = [pscustomobject]@{ ProcessName = [IO.Path]::GetFileNameWithoutExtension($env:REVISOR_EXE); Path = $env:REVISOR_EXE }
} else {
$abertas = @(Get-Process | Where-Object { ($_.ProcessName -match $vscode -or $_.ProcessName -match $jet -or $_.ProcessName -match $outras) -and $_.MainWindowHandle -ne 0 -and $_.Path })
if ($abertas.Count -eq 0) { 'NENHUMA'; exit }
$pasta = Split-Path $env:REVISOR_RAIZ -Leaf
$p = $abertas | Sort-Object @{ Expression = { $_.MainWindowTitle.Contains($pasta) }; Descending = $true }, @{ Expression = { $_.StartTime }; Descending = $true } | Select-Object -First 1
}
if (-not $f) {
  # Só o projeto; os editores que não abrem pastas ficam para quando houver um arquivo.
  if ($p.ProcessName -match $jet -or $p.ProcessName -match $outras -or $env:REVISOR_MODO -eq 'extensao') { $a = '"{0}"' -f $r } else { 'NADA'; exit }
}
elseif ($p.ProcessName -match $vscode -or $env:REVISOR_MODO -eq 'extensao') { $a = '"{0}" --goto "{1}:{2}"' -f $r, $f, $l }
elseif ($p.ProcessName -match $jet) { $a = '"{0}" --line {2} "{1}"' -f $r, $f, $l }
elseif ($p.ProcessName -eq 'devenv') { $a = '/Edit "{0}"' -f $f }
elseif ($p.ProcessName -match $outras) { $a = '"{0}" "{1}:{2}"' -f $r, $f, $l }
elseif ($p.ProcessName -eq 'notepad++') { $a = '-n{1} "{0}"' -f $f, $l }
else { $a = '"{0}"' -f $f }
if ($env:REVISOR_SIMULAR) { "$($p.ProcessName) $a"; exit }
Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
Start-Process -FilePath $p.Path -ArgumentList $a
$p.ProcessName
`

export const semIde = (ide: Ide) => `O ${ide.nome} não está mais neste computador. Escolha outra IDE na tela inicial.`

async function pedir($: Motor, c: Contexto, ide: Ide | undefined, caminho: string, linha: number): Promise<string> {
  const r = await $.process.run(['powershell.exe', '-NoProfile', '-NonInteractive', '-Command', SCRIPT], {
    timeoutMs: 20000,
    env: {
      REVISOR_RAIZ: c.raiz.replace(/\//g, '\\'),
      REVISOR_ARQUIVO: caminho.replace(/\//g, '\\'),
      REVISOR_LINHA: String(linha),
      REVISOR_EXE: ide?.exe ?? '',
      REVISOR_MODO: ide?.modo ?? '',
    },
  })
  if (r.exitCode !== 0) throw new Error(`não foi possível abrir a IDE: ${r.stderr.trim().slice(0, 200)}`)
  return r.stdout.trim()
}

/** Abre a IDE no projeto; false se ela não está mais no computador. */
export async function abrirProjeto($: Motor, c: Contexto, ide: Ide): Promise<boolean> {
  return (await pedir($, c, ide, '', 1)) !== 'SUMIU'
}

export async function abrirNaIde($: Motor, c: Contexto, caminho: string, linha: number, ide?: Ide): Promise<Resultado> {
  if (!/^[A-Z]:/.test(c.raiz)) return { ok: false, texto: 'Ver na IDE só funciona no Windows.' }
  if (!(await $.fs.exists(caminho))) return { ok: false, texto: 'O arquivo não existe mais no disco, então não há o que abrir na IDE.' }
  const saida = await pedir($, c, ide, caminho, linha)
  if (saida === 'NENHUMA') {
    return { ok: false, texto: 'Nenhuma IDE aberta. Abra a sua (VS Code, Cursor, Windsurf, Kiro, WebStorm, PyCharm…) e tente de novo.' }
  }
  if (saida === 'SUMIU') return { ok: false, texto: semIde(ide!) }
  return { ok: true, texto: `Aberto em ${ide?.nome ?? saida.replace(/64$/, '')}` }
}
