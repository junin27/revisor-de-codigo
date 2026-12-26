import type { EngineInterface } from 'claude-code'
import type { Contexto } from './armazem.ts'
import { HTML, PROGRAMA } from './pagina.ts'
import type { Resultado } from './revisao.ts'
import { servir } from './servidor.ts'

type Motor = EngineInterface

// Acha um navegador que abra janela sem abas. O perfil é separado do perfil do usuário.
// Os caminhos chegam por variáveis de ambiente, nunca dentro do script.
export const SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
# Pelo título: procurar a janela em todos os processos leva segundos.
if ((New-Object -ComObject WScript.Shell).AppActivate($env:REVISOR_TITULO)) { 'JA_ABERTA'; exit }
$exe = $null
foreach ($nome in 'msedge', 'chrome', 'brave', 'vivaldi') {
  foreach ($chave in 'HKCU:', 'HKLM:') {
    $item = Get-ItemProperty -Path "$chave\Software\Microsoft\Windows\CurrentVersion\App Paths\$nome.exe" -ErrorAction SilentlyContinue
    $achado = if ($item) { "$($item.'(default)')".Trim('"') }
    if (-not $exe -and $achado -and (Test-Path -LiteralPath $achado)) { $exe = $achado }
  }
}
$url = $env:REVISOR_PAGINA
$a = '--app="{0}" --user-data-dir="{1}" --start-maximized --no-first-run --no-default-browser-check --disable-sync --disable-extensions --disable-background-networking --disable-component-update' -f $url, $env:REVISOR_PERFIL
if ($env:REVISOR_SIMULAR) { "$exe $a"; exit }
if ($exe) { Start-Process -FilePath $exe -ArgumentList $a; 'JANELA' }
else { Start-Process -FilePath $env:REVISOR_PAGINA; 'NAVEGADOR' }
`

/** A página, igual para o navegador e para o VS Code. */
export async function gravarPagina($: Motor, pasta: string): Promise<void> {
  await $.fs.write(`${pasta}/index.html`, HTML)
  await $.fs.write(`${pasta}/pagina.js`, PROGRAMA)
}

/** Os dados já devem estar gravados na pasta. */
export async function abrirJanela($: Motor, c: Contexto, pasta: string, receber: (acao: unknown) => void): Promise<Resultado | undefined> {
  await gravarPagina($, pasta)
  const { endereco, marca } = await servir($, pasta, receber)
  const r = await $.process.run(['powershell.exe', '-NoProfile', '-NonInteractive', '-Command', SCRIPT], {
    timeoutMs: 20000,
    env: {
      // A marca muda a cada servidor: uma janela que ficou para trás não é confundida com esta.
      REVISOR_TITULO: `Revisão - ${c.raiz.split('/').pop()} (${marca})`,
      REVISOR_PAGINA: endereco,
      REVISOR_PERFIL: `${c.pasta.slice(0, c.pasta.lastIndexOf('/'))}/perfil-da-janela`.replace(/\//g, '\\'),
    },
  })
  if (r.exitCode !== 0) return { ok: false, texto: `Não foi possível abrir a janela: ${r.stderr.trim().slice(0, 200)}` }
  return undefined
}
