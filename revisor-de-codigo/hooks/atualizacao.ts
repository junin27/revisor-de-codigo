import type { EngineInterface } from 'claude-code'
import type { Contexto } from './armazem.ts'
import { normalizar } from './armazem.ts'
import { semControle } from './texto.ts'

// Procura versão nova no GitHub e atualiza pelo próprio Claude Code.
// A consulta só baixa um arquivo público: nada do projeto da pessoa é enviado.

type Motor = EngineInterface

const NOVIDADES = 'https://raw.githubusercontent.com/junin27/revisor-de-codigo/main/revisor-de-codigo/novidades.json'
// O endereço acima pode entregar uma cópia de até 5 minutos atrás; este, de 1, mas só atende 60 consultas por hora.
const RECENTE = 'https://api.github.com/repos/junin27/revisor-de-codigo/contents/revisor-de-codigo/novidades.json'
const INTERVALO = 60 * 60 * 1000

export type Novidade = { versao: string; itens: string[] }

export type Atualizacao = {
  /** A versão que está rodando. */
  atual: string
  /** Do que há de mais novo para o mais antigo; vazio quando está em dia. */
  novas: Novidade[]
  estado: 'parado' | 'buscando' | 'atualizando' | 'pronta'
  /** A pessoa clicou no botão e o quadro está na tela. */
  aberta: boolean
  resultado?: { ok: boolean; texto: string }
}

export async function versaoAtual($: Motor): Promise<string> {
  return String(JSON.parse(await $.fs.read(`${$.plugin.root}/.claude-plugin/plugin.json`)).version)
}

/** Positivo quando `a` é mais nova que `b`. */
export function comparar(a: string, b: string): number {
  const [x, y] = [a, b].map(v => v.split('.').map(Number)) as [number[], number[]]
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i]! - y[i]!
  return 0
}

/** Confere o que veio da internet: só texto curto, no formato esperado. */
export function lerNovidades(texto: string, atual: string): Novidade[] {
  const lista = JSON.parse(texto)
  if (!Array.isArray(lista)) throw new Error('o arquivo de novidades veio fora do formato')
  return lista.slice(0, 200)
    .filter(n => typeof n?.versao === 'string' && /^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(n.versao) && comparar(n.versao, atual) > 0)
    .sort((a, b) => comparar(b.versao, a.versao))
    .map(n => ({
      versao: n.versao,
      itens: (Array.isArray(n.itens) ? n.itens : []).filter((i: unknown) => typeof i === 'string').slice(0, 20).map((i: string) => semControle(i).slice(0, 400)),
    }))
}

async function baixar($: Motor): Promise<string> {
  const r = await $.http.fetch(NOVIDADES, { timeoutMs: 15000 })
  if (!r.ok) throw new Error(`o GitHub respondeu ${r.status}`)
  return r.text
}

/** undefined quando não deu: o endereço comum ainda pode responder. */
async function baixarRecente($: Motor): Promise<string | undefined> {
  try {
    const r = await $.http.fetch(RECENTE, { timeoutMs: 8000, headers: { Accept: 'application/vnd.github.raw+json', 'User-Agent': 'revisor-de-codigo' } })
    return r.ok && Array.isArray(JSON.parse(r.text)) ? r.text : undefined
  } catch {
    return undefined
  }
}

/** `agora` ignora a última consulta; sem ele, todos os chats juntos consultam uma vez por hora. */
export async function procurarNovidades($: Motor, c: Contexto, atual: string, agora: boolean): Promise<Novidade[]> {
  const guardado = normalizar(`${c.pasta}/../novidades.json`)
  const hora = await $.clock.now()
  if (!agora && (await $.fs.exists(guardado))) {
    try {
      const { quando, texto } = JSON.parse(await $.fs.read(guardado))
      if (hora - quando < INTERVALO && hora >= quando) return lerNovidades(texto, atual)
    } catch {
      // Estragado: consulta de novo.
    }
  }
  const texto = (agora ? await baixarRecente($) : undefined) ?? (await baixar($))
  const novas = lerNovidades(texto, atual)
  await $.fs.write(guardado, JSON.stringify({ quando: hora, texto }))
  return novas
}

// O app do Claude pode não ter o comando "claude" no terminal: usa o programa desta sessão.
const NO_WINDOWS = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false
$exe = 'claude'
if ($env:CLAUDE_PID) {
  $p = (Get-Process -Id $env:CLAUDE_PID -ErrorAction SilentlyContinue).Path
  if ($p -and (Split-Path $p -Leaf) -eq 'claude.exe') { $exe = $p }
}
$partes = $env:REVISOR_ARGUMENTOS -split ' '
$ErrorActionPreference = 'Continue'
& $exe @partes
exit $LASTEXITCODE
`

async function claude($: Motor, argumentos: string): Promise<string> {
  const windows = /^[A-Za-z]:/.test($.plugin.root)
  const r = await $.process.run(
    windows ? ['powershell.exe', '-NoProfile', '-NonInteractive', '-Command', NO_WINDOWS]
      : ['sh', '-c', '"${CLAUDE_CODE_EXECPATH:-claude}" $REVISOR_ARGUMENTOS'],
    { timeoutMs: 180000, env: { ...(await $.process.hookEnv()), REVISOR_ARGUMENTOS: argumentos } })
  if (r.exitCode !== 0) throw new Error(semControle(r.stderr.trim() || r.stdout.trim()).slice(-300) || `o Claude Code devolveu o código ${r.exitCode}`)
  return r.stdout
}

type Instalado = { id: string; version: string; scope: string; installPath?: string; readFromFolder?: string }

/** Abrir o Claude Code só para perguntar isto leva segundos; o registro dele em disco responde na hora. */
async function doRegistro($: Motor): Promise<Instalado | undefined> {
  const partes = /^(.*)\/cache\/([\w.-]+)\/revisor-de-codigo\/[^/]+$/.exec(normalizar($.plugin.root))
  if (!partes) return undefined
  try {
    const id = `revisor-de-codigo@${partes[2]}`
    const lista = JSON.parse(await $.fs.read(`${partes[1]}/installed_plugins.json`)).plugins[id]
    const [um] = lista
    if (lista.length !== 1 || !/^(user|project|local)$/.test(um.scope) || !/^\d+\.\d+\.\d+$/.test(um.version)) return undefined
    return { id, version: um.version, scope: um.scope }
  } catch {
    return undefined
  }
}

async function instalado($: Motor): Promise<Instalado> {
  const rapido = await doRegistro($)
  if (rapido) return rapido
  const saida = await claude($, 'plugin list --json')
  const lista: Instalado[] = JSON.parse(saida.slice(saida.indexOf('[')))
  const meus = lista.filter(p => /^revisor-de-codigo@[\w.-]+$/.test(p.id) && /^(user|project|local)$/.test(p.scope))
  const igual = (a?: string) => a !== undefined && normalizar(a).toLowerCase() === normalizar($.plugin.root).toLowerCase()
  const achado = meus.find(p => igual(p.readFromFolder) || igual(p.installPath)) ?? (meus.length === 1 ? meus[0] : undefined)
  if (!achado) throw new Error('não encontrei esta instalação do plugin')
  return achado
}

/** Devolve a versão que ficou instalada; ela só passa a valer depois de recarregar. */
export async function atualizarPlugin($: Motor, nova: string): Promise<string> {
  const antes = await instalado($)
  if (antes.readFromFolder) {
    throw new Error('esta instalação lê o plugin direto de uma pasta do computador. Atualize essa pasta com "git pull"')
  }
  await claude($, `plugin marketplace update ${antes.id.split('@')[1]}`)
  await claude($, `plugin update ${antes.id} --scope ${antes.scope}`)
  const { version } = await instalado($)
  if (comparar(version, nova) < 0) throw new Error(`a versão ${nova} ainda não chegou; continua a ${version}. Tente de novo em alguns minutos`)
  return version
}
