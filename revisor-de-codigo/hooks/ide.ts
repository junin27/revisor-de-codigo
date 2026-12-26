import type { EngineInterface } from 'claude-code'
import type { Contexto } from './armazem.ts'
import type { Resultado } from './revisao.ts'

type Motor = EngineInterface

// Acha a IDE que já está aberta e pede a ela mesma para mostrar o arquivo.
// Os caminhos chegam por variáveis de ambiente, nunca dentro do script.
export const SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
$vscode = '^(Code|Code - Insiders|Cursor|Windsurf|Trae|Trae CN|VSCodium|Kiro|Antigravity|Antigravity IDE)$'
$jet = '^(idea|webstorm|pycharm|phpstorm|rider|clion|goland|rubymine|rustrover|datagrip|studio)(64)?$'
$outras = '^(devenv|sublime_text|zed)$'
$abertas = @(Get-Process | Where-Object { ($_.ProcessName -match $vscode -or $_.ProcessName -match $jet -or $_.ProcessName -match $outras) -and $_.MainWindowHandle -ne 0 -and $_.Path })
if ($abertas.Count -eq 0) { 'NENHUMA'; exit }
$pasta = Split-Path $env:REVISOR_RAIZ -Leaf
$p = $abertas | Sort-Object @{ Expression = { $_.MainWindowTitle.Contains($pasta) }; Descending = $true }, @{ Expression = { $_.StartTime }; Descending = $true } | Select-Object -First 1
$f = $env:REVISOR_ARQUIVO; $r = $env:REVISOR_RAIZ; $l = $env:REVISOR_LINHA
if ($p.ProcessName -match $vscode) { $a = '"{0}" --goto "{1}:{2}"' -f $r, $f, $l }
elseif ($p.ProcessName -match $jet) { $a = '"{0}" --line {2} "{1}"' -f $r, $f, $l }
elseif ($p.ProcessName -eq 'devenv') { $a = '/Edit "{0}"' -f $f }
else { $a = '"{0}" "{1}:{2}"' -f $r, $f, $l }
if ($env:REVISOR_SIMULAR) { "$($p.ProcessName) $a"; exit }
Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
Start-Process -FilePath $p.Path -ArgumentList $a
$p.ProcessName
`

export async function abrirNaIde($: Motor, c: Contexto, caminho: string, linha: number): Promise<Resultado> {
  if (!/^[A-Z]:/.test(c.raiz)) return { ok: false, texto: 'Ver na IDE só funciona no Windows.' }
  if (!(await $.fs.exists(caminho))) return { ok: false, texto: 'O arquivo não existe mais no disco, então não há o que abrir na IDE.' }
  const r = await $.process.run(['powershell.exe', '-NoProfile', '-NonInteractive', '-Command', SCRIPT], {
    timeoutMs: 20000,
    env: {
      REVISOR_RAIZ: c.raiz.replace(/\//g, '\\'),
      REVISOR_ARQUIVO: caminho.replace(/\//g, '\\'),
      REVISOR_LINHA: String(linha),
    },
  })
  const saida = r.stdout.trim()
  if (r.exitCode !== 0) return { ok: false, texto: `Não foi possível abrir a IDE: ${r.stderr.trim().slice(0, 200)}` }
  if (saida === 'NENHUMA') {
    return { ok: false, texto: 'Nenhuma IDE aberta. Abra a sua (VS Code, Cursor, Windsurf, Kiro, WebStorm, PyCharm…) e tente de novo.' }
  }
  return { ok: true, texto: `Aberto em ${saida.replace(/64$/, '')}` }
}
