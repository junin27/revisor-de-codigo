import type { EngineInterface } from 'claude-code'

// A janela do AMPLIAR precisa devolver os cliques ao mod, e uma página não grava
// arquivos. Este servidor mínimo só atende este computador (127.0.0.1), só com o
// código secreto da sessão no endereço, e só entrega os quatro arquivos da janela.

type Motor = EngineInterface

export const SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
$pasta = $env:REVISOR_PASTA; $base = "/$($env:REVISOR_SEGREDO)/"
$tipos = @{ 'index.html' = 'text/html'; 'pagina.js' = 'text/javascript'; 'dados.json' = 'application/json'; 'estado.json' = 'application/json' }
$escuta = New-Object Net.Sockets.TcpListener ([Net.IPAddress]::Loopback), 0
$escuta.Start()
$porta = $escuta.LocalEndpoint.Port
$casa = "127.0.0.1:$porta"
[Console]::Out.WriteLine("PORTA $porta"); [Console]::Out.Flush()

function Get-Resposta($fluxo) {
  $junto = New-Object IO.MemoryStream; $buf = New-Object byte[] 65536; $fim = -1
  while ($fim -lt 0) {
    $n = $fluxo.Read($buf, 0, $buf.Length)
    if ($n -le 0 -or $junto.Length -gt 65536) { return 400 }
    $junto.Write($buf, 0, $n)
    $fim = [Text.Encoding]::ASCII.GetString($junto.ToArray()).IndexOf("$([char]13)$([char]10)$([char]13)$([char]10)")
  }
  $linhas = [Text.Encoding]::ASCII.GetString($junto.ToArray(), 0, $fim) -split "$([char]13)$([char]10)"
  $metodo, $alvo, $null = $linhas[0] -split ' '
  $cab = @{}
  foreach ($l in $linhas[1..$linhas.Count]) { if ($l) { $i = $l.IndexOf(':'); if ($i -gt 0) { $cab[$l.Substring(0, $i).ToLowerInvariant()] = $l.Substring($i + 1).Trim() } } }
  if ($cab['host'] -cne $casa -or -not "$alvo".StartsWith($base, [StringComparison]::Ordinal)) { return 403 }
  $nome = ("$alvo".Substring($base.Length) -split '\?')[0]
  if ($metodo -ceq 'POST' -and $nome -ceq 'acao') {
    if ($cab['origin'] -cne "http://$casa") { return 403 }
    $total = 0
    if (-not [int]::TryParse($cab['content-length'], [ref]$total) -or $total -le 0 -or $total -gt 500000) { return 400 }
    while ($junto.Length -lt $fim + 4 + $total) {
      $n = $fluxo.Read($buf, 0, $buf.Length)
      if ($n -le 0) { return 400 }
      $junto.Write($buf, 0, $n)
    }
    [Console]::Out.WriteLine('ACAO ' + [Convert]::ToBase64String($junto.ToArray(), $fim + 4, $total)); [Console]::Out.Flush()
    return 204
  }
  if ($metodo -cne 'GET') { return 405 }
  if (-not $nome) { $nome = 'index.html' }
  if (-not $tipos.ContainsKey($nome)) { return 404 }
  $f = [IO.File]::Open([IO.Path]::Combine($pasta, $nome), 'Open', 'Read', 'ReadWrite,Delete')
  try { $m = New-Object IO.MemoryStream; $f.CopyTo($m); return @{ tipo = $tipos[$nome]; corpo = $m.ToArray() } } finally { $f.Dispose() }
}

$abertos = New-Object Collections.ArrayList
$uso = [Diagnostics.Stopwatch]::StartNew(); $sinal = [Diagnostics.Stopwatch]::StartNew()
# Dez minutos sem nenhuma janela perguntando: ninguém está usando.
while ($uso.Elapsed.TotalMinutes -lt 10) {
  # Se o Claude Code fechou, escrever falha e o servidor acaba junto.
  if ($sinal.Elapsed.TotalSeconds -gt 10) { [Console]::Out.WriteLine('VIVO'); [Console]::Out.Flush(); $sinal.Restart() }
  while ($escuta.Pending()) { [void]$abertos.Add(@{ c = $escuta.AcceptTcpClient(); t = [Diagnostics.Stopwatch]::StartNew() }) }
  $fez = $false
  foreach ($a in @($abertos)) {
    # O navegador abre conexões de reserva, sem pedir nada: não esperar por elas.
    if ($a.c.Available -eq 0) { if ($a.t.Elapsed.TotalSeconds -gt 20) { $a.c.Close(); $abertos.Remove($a) }; continue }
    $fez = $true
    try {
      $a.c.ReceiveTimeout = 2000; $a.c.SendTimeout = 5000
      $fluxo = $a.c.GetStream()
      try { $r = Get-Resposta $fluxo } catch { $r = 404 }
      $corpo = New-Object byte[] 0; $codigo = $r; $tipo = 'text/plain'
      if ($r -is [hashtable]) { $corpo = [byte[]]$r.corpo; $codigo = 200; $tipo = $r.tipo; $uso.Restart() }
      $topo = "HTTP/1.1 $codigo X", "Content-Type: $tipo; charset=utf-8", "Content-Length: $($corpo.Length)", 'Cache-Control: no-store', 'X-Content-Type-Options: nosniff', 'X-Frame-Options: DENY', 'Referrer-Policy: no-referrer', 'Cross-Origin-Resource-Policy: same-origin', 'Connection: close', '', '' -join "$([char]13)$([char]10)"
      $bytes = [Text.Encoding]::ASCII.GetBytes($topo)
      $fluxo.Write($bytes, 0, $bytes.Length); $fluxo.Write($corpo, 0, $corpo.Length); $fluxo.Flush()
      $a.c.Client.Shutdown('Send')
    } catch { }
    $a.c.Close(); $abertos.Remove($a)
  }
  if (-not $fez) { Start-Sleep -Milliseconds 20 }
}
`

export type Servidor = { endereco: string; marca: string }

const ligados = new Map<string, Promise<Servidor>>()

/** Um servidor por pasta. Ele morre com a sessão. */
export function servir($: Motor, pasta: string, receber: (acao: unknown) => void): Promise<Servidor> {
  const pronto = ligados.get(pasta)
  if (pronto) return pronto
  const segredo = crypto.randomUUID().replace(/-/g, '')
  const novo = new Promise<Servidor>((ok, falha) => {
    void (async () => {
      let resto = ''
      let erros = ''
      try {
        const filho = $.process.spawn({
          argv: ['powershell.exe', '-NoProfile', '-NonInteractive', '-Command', SCRIPT],
          // Fora do projeto: um programa rodando nele impediria renomear a pasta.
          cwd: pasta,
          env: { REVISOR_PASTA: pasta.replace(/\//g, '\\'), REVISOR_SEGREDO: segredo },
        })
        for await (const { stream, text } of filho) {
          if (stream === 'stderr') {
            erros = (erros + text).slice(-500)
            continue
          }
          const linhas = (resto + text).split('\n')
          resto = linhas.pop()!
          for (const l of linhas) {
            const [tipo, valor = ''] = l.trim().split(' ')
            if (tipo === 'PORTA') ok({ endereco: `http://127.0.0.1:${valor}/${segredo}/`, marca: segredo.slice(0, 4) })
            else if (tipo === 'ACAO') {
              try {
                receber(JSON.parse(new TextDecoder().decode((Uint8Array as any).fromBase64(valor))))
              } catch {
                // Pedido malformado: ignora.
              }
            }
          }
        }
        throw new Error(erros.trim() || 'o servidor da janela fechou')
      } catch (erro) {
        ligados.delete(pasta)
        falha(erro)
      }
    })()
  })
  ligados.set(pasta, novo)
  return novo
}
