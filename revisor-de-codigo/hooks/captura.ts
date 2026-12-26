import type { EngineInterface } from 'claude-code'
import { avisar, carregar, chave, copiaDe, guardar, impressao, mudar, normalizar } from './armazem.ts'
import type { Contexto, Estado, Impressao, Registro } from './armazem.ts'

type Motor = EngineInterface

// ---------- Registro de um arquivo ----------

function achar(e: Estado, caminho: string): Registro | undefined {
  return e.registros.find(r => chave(r.caminho) === chave(caminho))
}

function trocar(e: Estado, r: Registro): Estado {
  const existe = e.registros.some(x => x.id === r.id)
  return {
    ...e,
    registros: existe ? e.registros.map(x => (x.id === r.id ? r : x)) : [...e.registros, r],
  }
}

function semRegistro(e: Estado, id: string): Estado {
  return { ...e, registros: e.registros.filter(r => r.id !== id) }
}

function novoRegistro(caminho: string, original: Impressao): Registro {
  return { id: crypto.randomUUID(), caminho, existia: original !== 'ausente', original, claude: original }
}

/** O arquivo está assim agora; o Claude o deixou assim. */
function depoisDoClaude(e: Estado, r: Registro, agora: Impressao): Estado {
  if (agora === r.original) return semRegistro(e, r.id)
  const { emAndamento: _, ...resto } = r
  return trocar(e, { ...resto, claude: agora })
}

/** O usuário mexeu num arquivo pendente antes desta ação do Claude? */
function antesDoClaude(e: Estado, r: Registro, agora: Impressao): Estado {
  if (r.emAndamento || agora === r.claude) return e
  // Voltou sozinho ao original: a revisão recomeça do zero.
  if (agora === r.original) return trocar(e, { ...r, claude: agora, misturado: false })
  return trocar(e, { ...r, claude: agora, misturado: true })
}

// ---------- Edit, Write e NotebookEdit ----------

/** Rascunhos e memória do próprio Claude não são código do usuário. */
export function ignorar(caminho: string, c: Contexto): boolean {
  const k = chave(caminho)
  if (k.startsWith(`${chave(c.pasta)}/`)) return true
  if (k.startsWith(`${chave(c.raiz)}/`)) return false
  return /\/\.claude\/|\/temp\/claude\/|^\/tmp\/claude/i.test(k)
}

export async function antesDaEdicao($: Motor, c: Contexto, caminho: string): Promise<Impressao> {
  const agora = await guardar($, c, caminho)
  await mudar($, c, e => {
    const r = achar(e, caminho)
    if (!r) return trocar(e, { ...novoRegistro(caminho, agora), emAndamento: true })
    const f = antesDoClaude(e, r, agora)
    return trocar(f, { ...achar(f, caminho)!, emAndamento: true })
  })
  return agora
}

export async function depoisDaEdicao($: Motor, c: Contexto, caminho: string): Promise<Impressao> {
  const agora = await impressao($, caminho)
  await mudar($, c, e => {
    const r = achar(e, caminho)
    return r ? depoisDoClaude(e, r, agora) : e
  })
  return agora
}

/** O app fechou no meio de uma edição: conclui o registro com o que está no disco. */
export async function retomar($: Motor, c: Contexto): Promise<void> {
  for (const r of (await carregar($, c)).registros) {
    if (r.emAndamento) await depoisDaEdicao($, c, r.caminho)
  }
}

// ---------- Terminal ----------
// Um índice git só nosso, fora do projeto e sem commits, fotografa a pasta.
// O repositório do usuário nunca é lido nem alterado.

const ATRIBUTOS = '* -text -filter -ident -working-tree-encoding -diff\n'
const EXCLUIR = ['node_modules/', '.venv/', 'venv/', '__pycache__/'].join('\n') + '\n'

let fila: Promise<unknown> = Promise.resolve()
const semTerminal = new Map<string, string>()

/** Arquivos que o painel mexeu, para um comando em curso não levar a culpa. */
const acoes: { chave: string; impressao: Impressao; quando: number }[] = []
let relogio = 0

export function anotarAcao(caminho: string, agora: Impressao): void {
  acoes.push({ chave: chave(caminho), impressao: agora, quando: ++relogio })
  if (acoes.length > 2000) acoes.splice(0, 1000)
}

function naFila<T>(fn: () => Promise<T>): Promise<T> {
  const vez = fila.then(fn, fn)
  fila = vez.catch(() => undefined)
  return vez
}

async function git($: Motor, c: Contexto, args: string[], extra: { stdin?: string; indice?: string } = {}) {
  const dir = `${c.pasta}/fotos.git`
  return $.process.run(
    [
      'git', `--git-dir=${dir}`, `--work-tree=${c.raiz}`,
      '-c', 'core.autocrlf=false', '-c', 'core.safecrlf=false', '-c', 'core.longpaths=true',
      '-c', 'core.bare=false', '-c', 'core.fsmonitor=false', '-c', 'gc.auto=0', ...args,
    ],
    {
      cwd: c.raiz,
      timeoutMs: 90000,
      env: {
        GIT_INDEX_FILE: extra.indice ?? `${dir}/index`,
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_CONFIG_GLOBAL: '/dev/null',
        LC_ALL: 'C',
      },
      ...(extra.stdin === undefined ? {} : { stdin: extra.stdin }),
    },
  )
}

async function prepararFotos($: Motor, c: Contexto): Promise<void> {
  const dir = `${c.pasta}/fotos.git`
  if (await $.fs.exists(`${dir}/info/attributes`)) return
  const casa = normalizar((await $.env.get('USERPROFILE')) ?? (await $.env.get('HOME')) ?? '/')
  if (/^([A-Z]:)?\/?$/.test(c.raiz) || chave(c.raiz) === chave(casa)) {
    throw new Error('a sessão foi aberta numa pasta ampla demais (raiz do disco ou pasta do usuário)')
  }
  const r = await $.process.run(['git', 'init', '-q', '--bare', dir])
  if (r.exitCode !== 0) throw new Error(r.stderr.trim())
  await $.fs.write(`${dir}/info/exclude`, EXCLUIR)
  await $.fs.write(`${dir}/info/attributes`, ATRIBUTOS)
}

async function foto($: Motor, c: Contexto): Promise<string> {
  await prepararFotos($, c)
  for (let tentativa = 0; tentativa < 30; tentativa++) {
    const add = await git($, c, ['add', '-A', '--ignore-errors', '--', '.'])
    const aninhado = /'([^']+?)\/?' does not have a commit checked out/.exec(add.stderr)
    if (aninhado || add.stderr.includes('adding embedded git repository')) {
      await avisar($, c, 'aninhado',
        'Há um repositório git dentro do projeto. Mudanças feitas nele pelo terminal não aparecem aqui.')
    }
    if (aninhado) {
      const excluir = `${c.pasta}/fotos.git/info/exclude`
      await $.fs.write(excluir, `${await $.fs.read(excluir)}/${aninhado[1]}/\n`)
      continue
    }
    if (add.stderr.includes('index.lock')) {
      // Outra sessão usando o índice, ou a trava de um processo que morreu.
      if (tentativa === 25) await $.fs.remove(`${c.pasta}/fotos.git/index.lock`).catch(() => undefined)
      await $.clock.sleep(200)
      continue
    }
    if (add.exitCode !== 0 && /^error: open\(/m.test(add.stderr)) {
      await avisar($, c, 'bloqueado',
        'Alguns arquivos estavam em uso por outro programa e podem não ter sido conferidos após um comando de terminal.')
    } else if (add.exitCode !== 0) throw new Error(add.stderr.trim().slice(0, 300))
    const arvore = await git($, c, ['write-tree'])
    if (arvore.exitCode === 0) return arvore.stdout.trim()
    throw new Error(arvore.stderr.trim().slice(0, 300))
  }
  throw new Error('o índice de fotos ficou ocupado por tempo demais')
}

async function desligarTerminal($: Motor, c: Contexto, erro: unknown): Promise<void> {
  const motivo = String((erro as Error)?.message ?? erro).slice(0, 300)
  semTerminal.set(c.raiz, motivo)
  await avisar($, c, 'terminal',
    `Mudanças feitas por comandos de terminal não estão sendo detectadas nesta sessão. Motivo: ${motivo}`)
}

/** Tira a primeira foto em segundo plano, para o primeiro comando não esperar. */
export function aquecer($: Motor, c: Contexto): Promise<void> {
  return naFila(async () => {
    try {
      await avisar($, c, 'terminal', undefined)
      await foto($, c)
      await git($, c, ['prune', '--expire=2.days.ago'])
    } catch (erro) {
      await desligarTerminal($, c, erro)
    }
  })
}

export type Antes = { arvore?: string; quando: number; pendentes: Map<string, Impressao> }

/** `comCopia` guarda também o conteúdo dos pendentes, para animar só o que o comando mudar. */
export function antesDoComando($: Motor, c: Contexto, comCopia = false): Promise<Antes> {
  return naFila(async () => {
    const pendentes = new Map<string, Impressao>()
    for (const r of (await carregar($, c)).registros) {
      const agora = comCopia ? await guardar($, c, r.caminho) : await impressao($, r.caminho)
      pendentes.set(r.id, agora)
      if (agora !== r.claude) {
        await mudar($, c, e => {
          const atual = e.registros.find(x => x.id === r.id)
          return atual ? antesDoClaude(e, atual, agora) : e
        })
      }
    }
    const antes: Antes = { quando: relogio, pendentes }
    if (semTerminal.has(c.raiz)) return antes
    try {
      antes.arvore = await foto($, c)
    } catch (erro) {
      await desligarTerminal($, c, erro)
    }
    return antes
  })
}

type Mudanca = { caminho: string; objeto?: string }

export function depoisDoComando($: Motor, c: Contexto, antes: Antes): Promise<void> {
  return naFila(async () => {
    // Pendentes de qualquer lugar, inclusive ignorados pelo git ou fora da pasta.
    for (const r of (await carregar($, c)).registros) {
      const era = antes.pendentes.get(r.id)
      if (era === undefined || r.emAndamento) continue
      const agora = await impressao($, r.caminho)
      if (agora === era) continue
      await mudar($, c, e => {
        const atual = e.registros.find(x => x.id === r.id)
        return atual ? depoisDoClaude(e, atual, agora) : e
      })
    }

    if (antes.arvore === undefined) return
    try {
      const depois = await foto($, c)
      if (depois !== antes.arvore) await registrarMudancas($, c, antes, depois)
    } catch (erro) {
      await desligarTerminal($, c, erro)
    }
  })
}

async function registrarMudancas($: Motor, c: Contexto, antes: Antes, depois: string): Promise<void> {
  const r = await git($, c, ['diff-tree', '-r', '-z', '--raw', '--no-renames', '--no-abbrev', antes.arvore!, depois])
  if (r.exitCode !== 0 || r.isStdoutTruncated) {
    throw new Error(r.stderr.trim().slice(0, 300) || 'o comando mudou arquivos demais')
  }
  const campos = r.stdout.split('\0')
  const estado = await carregar($, c)
  const mudancas: Mudanca[] = []
  for (let i = 0; i + 1 < campos.length; i += 2) {
    const [modoA, modoD, objeto] = campos[i]!.slice(1).split(' ') as [string, string, string]
    const caminho = `${c.raiz}/${campos[i + 1]}`
    if (/^1[26]0000$/.test(modoA) || /^1[26]0000$/.test(modoD)) {
      await avisar($, c, 'especial', 'Um comando alterou links simbólicos ou repositórios aninhados, que não são mostrados aqui.')
      continue
    }
    if (ignorar(caminho, c) || achar(estado, caminho)) continue
    mudancas.push(modoA === '000000' ? { caminho } : { caminho, objeto })
  }

  const originais = await extrair($, c, mudancas)
  const novos: Registro[] = []
  for (const m of mudancas) {
    const agora = await impressao($, m.caminho)
    const original = m.objeto === undefined ? 'ausente' : originais.get(m.caminho)
    if (original === undefined) throw new Error(`original não recuperado: ${m.caminho}`)
    const doPainel = acoes.some(
      a => a.quando > antes.quando && a.chave === chave(m.caminho) && a.impressao === agora)
    if (agora !== original && !doPainel) novos.push({ ...novoRegistro(m.caminho, original), claude: agora })
  }
  if (novos.length === 0) return
  await mudar($, c, e => {
    const faltam = novos.filter(n => !achar(e, n.caminho))
    return faltam.length ? { ...e, registros: [...e.registros, ...faltam] } : e
  })
}

/** Recupera da foto os bytes exatos de antes do comando. */
async function extrair($: Motor, c: Contexto, mudancas: Mudanca[]): Promise<Map<string, Impressao>> {
  const saida = new Map<string, Impressao>()
  const alvos = mudancas.filter(m => m.objeto !== undefined)
  if (alvos.length === 0) return saida
  const lote = crypto.randomUUID()
  const indice = `${c.pasta}/extrair-${lote}.index`
  const prefixo = `${c.pasta}/extrair/${lote}-`
  const lista = alvos.map((m, i) => `100644 ${m.objeto}\t${i}\n`).join('')
  const a = await git($, c, ['update-index', '--index-info'], { stdin: lista, indice })
  const b = await git($, c, ['checkout-index', '-a', '-f', `--prefix=${prefixo}`], { indice })
  if (a.exitCode !== 0 || b.exitCode !== 0) throw new Error((a.stderr + b.stderr).trim().slice(0, 300))
  for (const [i, m] of alvos.entries()) {
    saida.set(m.caminho, await guardar($, c, `${prefixo}${i}`))
    await $.fs.remove(`${prefixo}${i}`)
  }
  await $.fs.remove(indice)
  return saida
}

/** O que um comando mudou, para animar no VS Code. */
export async function mudancasDoComando($: Motor, c: Contexto, antes: Antes) {
  return (await carregar($, c)).registros
    .filter(r => !r.emAndamento && antes.pendentes.get(r.id) !== r.claude)
    .map(r => ({ caminho: r.caminho, antes: antes.pendentes.get(r.id) ?? r.original, depois: r.claude }))
}

/** Apaga cópias de originais que nenhuma pendência usa há mais de 7 dias. */
export async function limpar($: Motor, c: Contexto): Promise<void> {
  const pasta = `${c.pasta}/originais`
  if (!(await $.fs.exists(pasta))) return
  const { registros, ultima } = await carregar($, c)
  const marcas = [
    ...registros.map(r => r.original),
    ...(ultima?.itens ?? []).flatMap(f => [f.registro.original, f.antes ?? f.depois]),
  ]
  const emUso = new Set(marcas.map(m => copiaDe(c, m).split('/').pop()))
  const limite = (await $.clock.now()) - 7 * 24 * 3600 * 1000
  for (const f of await $.fs.list(pasta)) {
    if (f.kind === 'file' && !emUso.has(f.name) && f.mtimeMs < limite) await $.fs.remove(`${pasta}/${f.name}`)
  }
}
