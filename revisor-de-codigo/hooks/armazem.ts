import type { EngineInterface, FsStat } from 'claude-code'

type Motor = EngineInterface

/** 'ausente', um sha256, ou 'grande:' e o hash dos pedaços, acima de 4 MiB. */
export type Impressao = string

export type Registro = {
  id: string
  caminho: string
  existia: boolean
  original: Impressao
  /** Como o arquivo ficou na última vez que o Claude mexeu nele. */
  claude: Impressao
  /** Uma ferramenta está mexendo nele agora. */
  emAndamento?: boolean
  /** O usuário editou o arquivo entre duas edições do Claude. */
  misturado?: boolean
}

/** Um arquivo de uma ação: como estava antes dela e como ficou. */
export type Feito = { registro: Registro; antes?: Impressao; depois: Impressao }

export type Estado = {
  versao: 1
  raiz: string
  registros: Registro[]
  avisos: Record<string, string>
  ultima?: { tipo: 'aceitar' | 'recusar'; itens: Feito[] }
}

export type Contexto = { raiz: string; pasta: string }

export const LIMITE_LEITURA = 4 * 1024 * 1024

const contextos = new Map<string, Contexto>()

export function normalizar(caminho: string, raiz = ''): string {
  let c = caminho.replace(/\\/g, '/')
  if (!/^([A-Za-z]:)?\//.test(c)) c = `${raiz}/${c}`
  const partes: string[] = []
  for (const p of c.split('/')) {
    if (p === '..') {
      if (partes.length > 1) partes.pop()
    } else if (p !== '.' && (p !== '' || partes.length === 0)) partes.push(p)
  }
  return partes.join('/').replace(/^[a-z]:/, d => d.toUpperCase())
}

/** Chave de comparação: no Windows, maiúsculas e minúsculas são o mesmo arquivo. */
export function chave(caminho: string): string {
  return /^[A-Z]:/.test(caminho) ? caminho.toLowerCase() : caminho
}

export function relativo(caminho: string, raiz: string): string {
  return chave(caminho).startsWith(`${chave(raiz)}/`) ? caminho.slice(raiz.length + 1) : caminho
}

export async function sha256(bytes: Uint8Array): Promise<string> {
  const resumo = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as never))
  return Array.from(resumo, b => b.toString(16).padStart(2, '0')).join('')
}

export async function contexto($: Motor): Promise<Contexto> {
  const raiz = normalizar(await $.session.root())
  const pronto = contextos.get(raiz)
  if (pronto) return pronto
  const casa =
    (await $.env.get('REVISOR_DADOS')) ??
    `${(await $.env.get('USERPROFILE')) ?? (await $.env.get('HOME'))}/.revisor-de-codigo`
  const nome = (raiz.split('/').pop() || 'raiz').replace(/[^\w-]+/g, '-').slice(0, 40)
  const id = (await sha256(new TextEncoder().encode(chave(raiz)))).slice(0, 12)
  const novo = { raiz, pasta: `${normalizar(casa)}/${nome}-${id}` }
  contextos.set(raiz, novo)
  return novo
}

export async function lerBytes($: Motor, caminho: string): Promise<Uint8Array> {
  const { base64 } = await $.fs.read(caminho, { as: 'bytes' })
  return (Uint8Array as never as { fromBase64(t: string): Uint8Array }).fromBase64(base64)
}

export async function gravarBytes($: Motor, caminho: string, bytes: Uint8Array, versao?: number) {
  const dados = { base64: (bytes as never as { toBase64(): string }).toBase64() }
  if (versao === undefined) {
    await $.fs.write(caminho, dados)
    return true
  }
  return (await $.fs.write(caminho, dados, { ifVersion: versao })).isSet
}

const grandes = new Map<string, Impressao>()

/** Lê em pedaços; guarda o resultado, porque o painel pergunta a cada 2 s. */
async function impressaoGrande($: Motor, caminho: string, st: FsStat): Promise<Impressao> {
  const id = `${caminho}|${st.size}|${st.mtimeMs}|${st.version}`
  const pronta = grandes.get(id)
  if (pronta) return pronta
  const partes: string[] = []
  for (let offset = 0; offset < st.size; offset += LIMITE_LEITURA) {
    const { base64 } = await $.fs.read(caminho, { as: 'bytes', offset, length: LIMITE_LEITURA })
    partes.push(await sha256((Uint8Array as never as { fromBase64(t: string): Uint8Array }).fromBase64(base64)))
  }
  const marca = `grande:${await sha256(new TextEncoder().encode(partes.join()))}`
  if (grandes.size > 200) grandes.clear()
  grandes.set(id, marca)
  return marca
}

export async function impressao($: Motor, caminho: string): Promise<Impressao> {
  if (!(await $.fs.exists(caminho))) return 'ausente'
  const st = await $.fs.stat(caminho)
  if (st.kind !== 'file') return 'ausente'
  if (st.size > LIMITE_LEITURA) return impressaoGrande($, caminho, st)
  return sha256(await lerBytes($, caminho))
}

export function copiaDe(c: Contexto, original: Impressao): string {
  return `${c.pasta}/originais/${original.replace(/:/g, '-')}`
}

/** Guarda o conteúdo que está em `caminho` e devolve a impressão do que guardou. */
export async function guardar($: Motor, c: Contexto, caminho: string): Promise<Impressao> {
  if (!(await $.fs.exists(caminho))) return 'ausente'
  const st = await $.fs.stat(caminho)
  if (st.kind !== 'file') return 'ausente'
  if (st.size > LIMITE_LEITURA) {
    const marca = await impressaoGrande($, caminho, st)
    const destino = copiaDe(c, marca)
    if ((await impressao($, destino)) !== marca) await $.fs.copy(caminho, destino)
    return marca
  }
  return guardarBytes($, c, await lerBytes($, caminho))
}

export async function guardarBytes($: Motor, c: Contexto, bytes: Uint8Array): Promise<Impressao> {
  const marca = await sha256(bytes)
  const destino = copiaDe(c, marca)
  // Uma cópia cortada por um desligamento não pode passar por boa.
  if ((await impressao($, destino)) !== marca) await gravarBytes($, destino, bytes)
  return marca
}

function vazio(c: Contexto): Estado {
  return { versao: 1, raiz: c.raiz, registros: [], avisos: {} }
}

async function lerEstado($: Motor, c: Contexto): Promise<{ estado: Estado; versao: number }> {
  const arquivo = `${c.pasta}/estado.json`
  for (let tentativa = 0; ; tentativa++) {
    if (!(await $.fs.exists(arquivo))) return { estado: vazio(c), versao: 0 }
    const { version } = await $.fs.stat(arquivo)
    try {
      return { estado: JSON.parse(await $.fs.read(arquivo)) as Estado, versao: version ?? 0 }
    } catch (erro) {
      // Outra sessão pode estar no meio da gravação: espera antes de usar a reserva.
      if (tentativa < 5) {
        await $.clock.sleep(50)
        continue
      }
      const reserva = `${c.pasta}/estado.reserva.json`
      if (!(await $.fs.exists(reserva))) throw erro
      return { estado: JSON.parse(await $.fs.read(reserva)) as Estado, versao: version ?? 0 }
    }
  }
}

export async function carregar($: Motor, c: Contexto): Promise<Estado> {
  return (await lerEstado($, c)).estado
}

/** Muda o estado no disco; se outra sessão gravou antes, relê e aplica de novo. */
export async function mudar($: Motor, c: Contexto, fn: (e: Estado) => Estado): Promise<Estado> {
  for (let tentativa = 0; tentativa < 40; tentativa++) {
    const { estado, versao } = await lerEstado($, c)
    const novo = fn(estado)
    if (novo === estado) return estado
    const texto = JSON.stringify(novo)
    const { isSet } = await $.fs.write(`${c.pasta}/estado.json`, texto, { ifVersion: versao })
    if (isSet) {
      await $.fs.write(`${c.pasta}/estado.reserva.json`, texto)
      return novo
    }
    await $.clock.sleep(25)
  }
  throw new Error('não foi possível gravar o estado da revisão')
}

export async function avisar($: Motor, c: Contexto, tipo: string, texto: string | undefined) {
  await mudar($, c, e => {
    if (e.avisos[tipo] === texto) return e
    const avisos = { ...e.avisos }
    if (texto === undefined) delete avisos[tipo]
    else avisos[tipo] = texto
    return { ...e, avisos }
  })
}
