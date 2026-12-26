import type { EngineInterface } from 'claude-code'
import { normalizar } from './armazem.ts'
import type { Contexto } from './armazem.ts'

// Quais IDEs existem neste computador e qual delas a pessoa escolheu para o ao vivo.

type Motor = EngineInterface

export type Ide = {
  /** Nas baseadas no VS Code, o applicationName; a extensão se reconhece por ele. */
  id: string
  nome: string
  exe: string
  /** 'extensao': anima o código e mostra a revisão. 'arquivo': só abre o arquivo na linha. */
  modo: 'extensao' | 'arquivo'
  aberta: boolean
  adicionada: boolean
  /** Só nas baseadas no VS Code: a pasta de dados no perfil e o comando que instala extensões. */
  dados?: string
  comando?: string
}

type Guardado = { escolhida?: Ide; adicionadas: string[] }

// Toda IDE baseada no VS Code tem um product.json igual ao dele: até as que não conhecemos são achadas.
export const DETECTAR = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false
$conhecidas = @{
  idea = 'IntelliJ IDEA'; webstorm = 'WebStorm'; pycharm = 'PyCharm'; phpstorm = 'PhpStorm'; rider = 'Rider'; clion = 'CLion'
  goland = 'GoLand'; rubymine = 'RubyMine'; rustrover = 'RustRover'; datagrip = 'DataGrip'; studio = 'Android Studio'
  devenv = 'Visual Studio'; sublime_text = 'Sublime Text'; zed = 'Zed'; 'notepad++' = 'Notepad++'; eclipse = 'Eclipse'; netbeans = 'NetBeans'
}
$minhas = @($env:REVISOR_IDES -split '\|' | Where-Object { $_ })
$abertas = @{}
if (-not $env:REVISOR_SO_MINHAS) { foreach ($p in Get-CimInstance -Query 'SELECT ExecutablePath FROM Win32_Process') { if ($p.ExecutablePath) { $abertas[$p.ExecutablePath] = $true } } }
$exes = New-Object Collections.ArrayList
$minhas + @($abertas.Keys) | ForEach-Object { [void]$exes.Add($_) }
if (-not $env:REVISOR_SO_MINHAS) {
  $win = 'SOFTWARE\Microsoft\Windows\CurrentVersion'
  foreach ($raiz in [Microsoft.Win32.Registry]::LocalMachine, [Microsoft.Win32.Registry]::CurrentUser) {
    foreach ($lugar in "$win\Uninstall", 'SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall', "$win\App Paths") {
      $k = $raiz.OpenSubKey($lugar)
      if (-not $k) { continue }
      $valor = if ($lugar -like '*App Paths') { '' } else { 'DisplayIcon' }
      foreach ($n in $k.GetSubKeyNames()) {
        $sub = $k.OpenSubKey($n)
        if ($sub -and "$($sub.GetValue($valor))" -match '^"?([^"]+?\.exe)"?\s*(,.*)?$') { [void]$exes.Add($Matches[1]) }
      }
    }
  }
  $wsh = New-Object -ComObject WScript.Shell
  foreach ($l in Get-ChildItem "$env:APPDATA\Microsoft\Windows\Start Menu\Programs", "$env:ProgramData\Microsoft\Windows\Start Menu\Programs" -Recurse -Filter *.lnk) { [void]$exes.Add($wsh.CreateShortcut($l.FullName).TargetPath) }
}
$achadas = @{}
$vistas = @{}
$apps = @{}
foreach ($exe in $exes) {
  if ("$exe" -notmatch '\.exe$' -or $vistas[$exe]) { continue }
  $vistas[$exe] = $true
  if ($exe.StartsWith("$env:SystemRoot\", 'OrdinalIgnoreCase') -and $minhas -notcontains $exe) { continue }
  if (-not [IO.File]::Exists($exe)) { continue }
  $dir = [IO.Path]::GetDirectoryName($exe)
  $base = [IO.Path]::GetFileNameWithoutExtension($exe)
  $minha = $minhas -contains $exe
  $ide = $null
  # As versões mais novas do VS Code guardam o programa numa subpasta com o código da versão.
  $app = $apps[$dir]
  if ($null -eq $app) {
    $app = ''
    $pastas = @($dir)
    if ([IO.Directory]::Exists("$dir\bin")) { try { $pastas += [IO.Directory]::GetDirectories($dir) } catch {} }
    foreach ($p in $pastas) { if ([IO.File]::Exists("$p\resources\app\product.json")) { $app = "$p\resources\app"; break } }
    $apps[$dir] = $app
  }
  if ($app) {
    $j = Get-Content -LiteralPath "$app\product.json" -Raw -Encoding UTF8 | ConvertFrom-Json
    $cmd = @("$dir\bin\$($j.applicationName).cmd", "$app\bin\$($j.applicationName).cmd") | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
    if ($j.applicationName -and $j.dataFolderName -and $cmd) {
      $certo = "$dir\$($j.nameShort).exe"
      if (Test-Path -LiteralPath $certo) { $exe = $certo } elseif ($base -match '^unins') { continue }
      $v = (Get-Content -LiteralPath "$app\package.json" -Raw | ConvertFrom-Json).version -replace '[^\d.].*$'
      $ide = @{ id = $j.applicationName; nome = $j.nameLong; modo = 'extensao'; dados = $j.dataFolderName; comando = $cmd; versao = $v }
    }
  }
  if (-not $ide) {
    $nome = $conhecidas[($base -replace '64$')]
    if (-not $nome) {
      if (-not $minha) { continue }
      $nome = "$((Get-Item -LiteralPath $exe).VersionInfo.FileDescription)".Trim()
      if (-not $nome) { $nome = $base }
    }
    $ide = @{ id = ('exe-' + $(if ($minha -and -not $conhecidas[($base -replace '64$')]) { $exe } else { $nome })).ToLower() -replace '[^\w]+', '-'; nome = $nome; modo = 'arquivo'; versao = (Get-Item -LiteralPath $exe).VersionInfo.ProductVersion -replace '[^\d.].*$' }
  }
  $ide.exe = $exe; $ide.aberta = [bool]$abertas[$exe]; $ide.adicionada = $minha
  $ide.ordem = [version]'0.0'
  try { $ide.ordem = [version]$ide.versao } catch {}
  # Instalada duas vezes: vale a que a pessoa apontou, depois a aberta, depois a mais nova.
  $a = $achadas[$ide.id]
  if ($a -and -not ($ide.adicionada -and -not $a.adicionada)) {
    if ($a.adicionada -and -not $ide.adicionada) { continue }
    if ($a.aberta -and -not $ide.aberta) { continue }
    if ($a.aberta -eq $ide.aberta -and $a.ordem -ge $ide.ordem) { continue }
  }
  $achadas[$ide.id] = $ide
}
$saida = @($achadas.Values | ForEach-Object { $_.Remove('ordem'); $_.Remove('versao'); [pscustomobject]$_ })
ConvertTo-Json -InputObject $saida -Compress
`

// A janela de escolher arquivo do Windows. O dono invisível a traz para a frente do Claude.
const ESCOLHER = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false
Add-Type -AssemblyName System.Windows.Forms
$dono = New-Object Windows.Forms.Form -Property @{ TopMost = $true; ShowInTaskbar = $false; Opacity = 0; StartPosition = 'CenterScreen' }
$dono.Show(); $dono.Activate()
$d = New-Object Windows.Forms.OpenFileDialog -Property @{
  Title = 'Escolha o programa ou o atalho da sua IDE'; Filter = 'Programas e atalhos|*.exe;*.lnk'
  InitialDirectory = [Environment]::GetFolderPath('Desktop')
}
if ($d.ShowDialog($dono) -eq 'OK') { $d.FileName }
$dono.Close()
`

// O arquivo que mudou vai como argumento: num interpretador, isso executaria o código em vez de abri-lo.
export const CONFERIR = String.raw`
$ErrorActionPreference = 'Stop'
$f = [IO.File]::OpenRead($env:REVISOR_EXE)
try {
  $b = New-Object byte[] 4096
  $n = $f.Read($b, 0, 4096)
  $pe = [BitConverter]::ToInt32($b, 60)
  if ($b[0] -ne 77 -or $pe -lt 64 -or $pe + 94 -gt $n) { 'INVALIDO'; exit }
  $tipo = [BitConverter]::ToInt16($b, $pe + 92)
} finally { $f.Close() }
if ($tipo -ne 2 -or [IO.Path]::GetFileName($env:REVISOR_EXE) -match '^(explorer|wscript|mshta|pythonw|pyw|javaw|rundll32|regsvr32|msiexec|hh|control|mmc|unins\d*)\.exe$') { 'RECUSADO' } else { 'OK' }
`

// Tem de ser `function`: o Claude Code recusa o mod se `$` for para uma função guardada em const.
async function powershell($: Motor, script: string, env: Record<string, string>, timeoutMs: number) {
  return $.process.run(['powershell.exe', '-NoProfile', '-NonInteractive', '-Command', script], { timeoutMs, env })
}

const arquivoDe = (c: Contexto) => normalizar(`${c.pasta}/../ides.json`)

const valida = (x: any): x is Ide =>
  !!x && ['id', 'nome', 'exe'].every(k => typeof x[k] === 'string' && x[k]) && (x.modo === 'extensao' || x.modo === 'arquivo')

/** Lido do disco a cada vez: a escolha vale para todos os chats, e outro pode ter mudado. */
async function guardado($: Motor, c: Contexto): Promise<Guardado> {
  try {
    const j = JSON.parse(await $.fs.read(arquivoDe(c)))
    return {
      adicionadas: Array.isArray(j.adicionadas) ? j.adicionadas.filter((x: unknown) => typeof x === 'string') : [],
      ...(valida(j.escolhida) ? { escolhida: j.escolhida } : {}),
    }
  } catch {
    return { adicionadas: [] }
  }
}

async function gravar($: Motor, c: Contexto, g: Guardado): Promise<void> {
  await $.fs.write(arquivoDe(c), JSON.stringify(g))
}

async function detectar($: Motor, adicionadas: string[], soMinhas = false): Promise<Ide[]> {
  const r = await powershell($, DETECTAR, { REVISOR_IDES: adicionadas.join('|'), REVISOR_SO_MINHAS: soMinhas ? '1' : '' }, 120000)
  if (r.exitCode !== 0) throw new Error(`não foi possível procurar as IDEs: ${r.stderr.trim().slice(0, 200)}`)
  const lista: Ide[] = (JSON.parse(r.stdout.trim() || '[]') as unknown[]).filter(valida)
  const peso = (i: Ide) => (i.modo === 'extensao' ? 0 : 2) + (i.aberta ? 0 : 1)
  return lista.sort((a, b) => peso(a) - peso(b) || a.nome.localeCompare(b.nome))
}

/** As IDEs que existem agora neste computador, mais as que a pessoa adicionou. */
export async function listarIdes($: Motor, c: Contexto): Promise<Ide[]> {
  return detectar($, (await guardado($, c)).adicionadas)
}

export async function ideEscolhida($: Motor, c: Contexto): Promise<Ide | undefined> {
  return (await guardado($, c)).escolhida
}

/** Quem já usava o ao vivo antes de haver escolha continua no VS Code. */
export async function ideOuPadrao($: Motor, c: Contexto): Promise<Ide | undefined> {
  const atual = await ideEscolhida($, c)
  if (atual) return atual
  const padrao = (await listarIdes($, c)).find(i => i.id === 'code')
  if (padrao) await escolherIde($, c, padrao)
  return padrao
}

export async function escolherIde($: Motor, c: Contexto, ide: Ide): Promise<void> {
  await gravar($, c, { ...(await guardado($, c)), escolhida: ide })
}

/** Abre a janela de arquivos; undefined se a pessoa cancelou. */
export async function adicionarIde($: Motor, c: Contexto): Promise<Ide | undefined> {
  const r = await powershell($, ESCOLHER, {}, 600000)
  if (r.exitCode !== 0) throw new Error(`a janela de escolher o programa não abriu: ${r.stderr.trim().slice(0, 200)}`)
  const exe = r.stdout.trim()
  if (!exe) return undefined
  if (!/^[A-Za-z]:\\[^|"]+\.exe$/i.test(exe)) throw new Error('escolha o programa da IDE, um arquivo que termina em .exe')
  const conferido = (await powershell($, CONFERIR, { REVISOR_EXE: exe }, 20000)).stdout.trim()
  if (conferido !== 'OK') throw new Error('esse programa não é um editor com janela, então não dá para abrir o código nele')
  const [ide] = (await detectar($, [exe], true)).filter(i => i.adicionada)
  if (!ide) throw new Error('não foi possível ler esse programa')
  const g = await guardado($, c)
  await gravar($, c, { ...g, adicionadas: [...g.adicionadas.filter(x => x.toLowerCase() !== exe.toLowerCase()), exe] })
  return ide
}

export async function removerIde($: Motor, c: Contexto, ide: Ide): Promise<void> {
  const g = await guardado($, c)
  const pasta = (x: string) => x.slice(0, x.lastIndexOf('\\')).toLowerCase()
  // Numa baseada no VS Code, o programa guardado pode ser outro .exe da mesma pasta.
  await gravar($, c, { ...g, adicionadas: g.adicionadas.filter(x => pasta(x) !== pasta(ide.exe)) })
}
