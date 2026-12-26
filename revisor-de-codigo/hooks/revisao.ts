import type { EngineInterface } from 'claude-code'
import { carregar, chave, copiaDe, gravarBytes, guardar, guardarBytes, impressao, lerBytes, mudar, relativo } from './armazem.ts'
import type { Contexto, Feito, Impressao, Registro } from './armazem.ts'
import { anotarAcao } from './captura.ts'
import { blocos, comparar } from './diff.ts'
import { decodificar, linhas, linhasEmBytes } from './texto.ts'

type Motor = EngineInterface

export type Resultado = { ok: boolean; texto: string }

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`

async function versaoDe($: Motor, caminho: string): Promise<number> {
  return (await $.fs.exists(caminho)) ? ((await $.fs.stat(caminho)).version ?? -1) : 0
}

/** Põe o arquivo no estado `alvo`. Só grava se ele ainda estiver na versão lida. */
async function levarPara($: Motor, c: Contexto, caminho: string, alvo: Impressao, versao: number): Promise<string | undefined> {
  if (alvo === 'ausente') {
    if (versao !== 0 && !(await $.fs.remove(caminho, { ifVersion: versao })).isDeleted) return 'mudou neste instante'
  } else {
    const copia = copiaDe(c, alvo)
    // Nunca trocar o arquivo por uma cópia perdida ou danificada.
    if ((await impressao($, copia)) !== alvo) return 'a cópia guardada não foi encontrada ou está danificada'
    if (alvo.startsWith('grande:')) await $.fs.copy(copia, caminho)
    else if (!(await gravarBytes($, caminho, await lerBytes($, copia), versao))) return 'mudou neste instante'
  }
  return (await impressao($, caminho)) === alvo ? undefined : 'não foi possível confirmar a gravação'
}

/** Tira os registros da lista e guarda a ação para poder desfazer. */
async function encerrar($: Motor, c: Contexto, tipo: 'aceitar' | 'recusar', itens: Feito[]): Promise<void> {
  if (itens.length === 0) return
  const ids = new Set(itens.map(i => i.registro.id))
  for (const i of itens) anotarAcao(i.registro.caminho, i.depois)
  await mudar($, c, e => ({
    ...e, ultima: { tipo, itens }, registros: e.registros.filter(r => !ids.has(r.id)),
  }))
}

async function escolhidos($: Motor, c: Contexto, ids: readonly string[]): Promise<Registro[]> {
  const { registros } = await carregar($, c)
  return registros.filter(r => ids.includes(r.id))
}

const EM_USO = 'o Claude ainda está mexendo'
const SUMIU = 'Esta mudança já foi resolvida.'

function resumo(verbo: string, nomes: string[], falhas: string[], detalhe = ''): Resultado {
  const partes: string[] = []
  if (nomes.length === 1) partes.push(`${verbo}: ${nomes[0]}${detalhe}`)
  else if (nomes.length > 1) partes.push(`${verbo}: ${plural(nomes.length, 'arquivo', 'arquivos')}`)
  if (falhas.length) partes.push(`Sem alteração: ${falhas.slice(0, 5).join('; ')}${falhas.length > 5 ? `; e mais ${falhas.length - 5}` : ''}`)
  return { ok: falhas.length === 0, texto: partes.join('. ') || SUMIU }
}

/** Fica como está no disco e passa a ser a nova referência. */
export async function aceitar($: Motor, c: Contexto, ids: readonly string[]): Promise<Resultado> {
  const feitos: Feito[] = []
  const falhas: string[] = []
  for (const r of await escolhidos($, c, ids)) {
    if (r.emAndamento) falhas.push(`${relativo(r.caminho, c.raiz)} (${EM_USO})`)
    else feitos.push({ registro: r, depois: await impressao($, r.caminho) })
  }
  await encerrar($, c, 'aceitar', feitos)
  return resumo('Aceito', feitos.map(f => relativo(f.registro.caminho, c.raiz)), falhas)
}

/**
 * Devolve os arquivos ao original. Um arquivo que o usuário editou depois do
 * Claude só é tocado com `mesmoComConflito`, e o conteúdo dele fica guardado.
 */
export async function recusar($: Motor, c: Contexto, ids: readonly string[], mesmoComConflito = false): Promise<Resultado> {
  const feitos: Feito[] = []
  const falhas: string[] = []
  let detalhe = ''
  try {
    for (const r of await escolhidos($, c, ids)) {
      const nome = relativo(r.caminho, c.raiz)
      if (r.emAndamento) {
        falhas.push(`${nome} (${EM_USO})`)
        continue
      }
      // A versão vem antes da leitura: se algo mudar depois daqui, a gravação falha.
      const versao = await versaoDe($, r.caminho)
      const antes = await guardar($, c, r.caminho)
      if (!mesmoComConflito && (r.misturado || antes !== r.claude)) {
        falhas.push(`${nome} (conflito: você editou o arquivo depois do Claude)`)
        continue
      }
      const erro = await levarPara($, c, r.caminho, r.original, versao).catch(e => String(e?.message ?? e).slice(0, 200))
      if (erro) {
        falhas.push(`${nome} (${erro})`)
        continue
      }
      feitos.push({ registro: r, antes, depois: r.original })
      detalhe = !r.existia ? ' (arquivo novo apagado)' : antes === 'ausente' ? ' (arquivo recriado)' : ' (original restaurado)'
    }
  } finally {
    // Mesmo se algo falhar no meio, o que já foi restaurado pode ser desfeito.
    await encerrar($, c, 'recusar', feitos)
  }
  return resumo('Recusado', feitos.map(f => relativo(f.registro.caminho, c.raiz)), falhas, detalhe)
}

/** Um bloco do diff que estava na tela: `versao` é a do item desenhado. */
export type Bloco = { id: string; n: number; versao: string }

/** Os bytes da referência com o bloco aceito, ou os do arquivo com o bloco recusado. */
function montarBloco(a: Uint8Array, b: Uint8Array, n: number, tipo: 'aceitar' | 'recusar'): Uint8Array {
  const [ta, tb] = [decodificar(a), decodificar(b)]
  if (ta.tipo !== 'texto' || tb.tipo !== 'texto' || ta.codificacao !== tb.codificacao) {
    throw new Error('este arquivo só pode ser decidido inteiro')
  }
  const ops = comparar(linhas(ta.texto), linhas(tb.texto))
  const { de, total } = blocos(ops)
  if (n < 1 || n > total) throw new Error('bloco não encontrado')
  const [la, lb] = [linhasEmBytes(a), linhasEmBytes(b)]
  const partes = [tipo === 'aceitar' ? la.marca : lb.marca]
  let ia = 0
  let ib = 0
  ops.forEach((op, i) => {
    // Aceitar leva só o bloco para o lado novo; recusar traz só ele do original.
    const ladoNovo = (de[i] === n) === (tipo === 'aceitar')
    if (op.tipo !== '+' && (!ladoNovo || op.tipo === ' ')) partes.push(la.linhas[ia]!)
    if (op.tipo === '+' && ladoNovo) partes.push(lb.linhas[ib]!)
    if (op.tipo !== '+') ia++
    if (op.tipo !== '-') ib++
  })
  if (ia !== la.linhas.length || ib !== lb.linhas.length) throw new Error('não foi possível separar o bloco')
  const saida = new Uint8Array(partes.reduce((t, p) => t + p.length, 0))
  let em = 0
  for (const p of partes) {
    saida.set(p, em)
    em += p.length
  }
  return saida
}

/**
 * Aceita ou recusa só um bloco. Aceitar muda a referência e não toca no
 * arquivo; recusar grava o arquivo com aquele pedaço de volta ao original.
 */
export async function decidirBloco(
  $: Motor, c: Contexto, tipo: 'aceitar' | 'recusar', bloco: Bloco, mesmoComConflito = false,
): Promise<Resultado> {
  const [r] = await escolhidos($, c, [bloco.id])
  if (!r) return { ok: false, texto: SUMIU }
  const nome = relativo(r.caminho, c.raiz)
  const parar = (motivo: string): Resultado => ({ ok: false, texto: `Sem alteração: ${nome} (${motivo})` })
  if (r.emAndamento) return parar(EM_USO)

  const versao = await versaoDe($, r.caminho)
  const antes = await guardar($, c, r.caminho)
  // O número do bloco só vale para o diff que estava na tela.
  if (bloco.versao !== `${r.original}|${antes}`) return parar('o arquivo acabou de mudar; confira o diff de novo')
  const conflito = r.misturado === true || antes !== r.claude
  if (tipo === 'recusar' && conflito && !mesmoComConflito) return parar('conflito: você editou o arquivo depois do Claude')
  if ([r.original, antes].some(m => m === 'ausente' || m.startsWith('grande:'))) return parar('este arquivo só pode ser decidido inteiro')

  const copia = copiaDe(c, r.original)
  if ((await impressao($, copia)) !== r.original) return parar('a cópia guardada não foi encontrada ou está danificada')
  const bytes = montarBloco(await lerBytes($, copia), await lerBytes($, copiaDe(c, antes)), bloco.n, tipo)
  const novo = await guardarBytes($, c, bytes)

  if (tipo === 'recusar') {
    const erro = await levarPara($, c, r.caminho, novo, versao).catch(e => String(e?.message ?? e).slice(0, 200))
    if (erro) return parar(erro)
    anotarAcao(r.caminho, novo)
  }
  let feito = false
  await mudar($, c, e => {
    const atual = e.registros.find(x => x.id === r.id)
    feito = atual !== undefined && (tipo === 'recusar' || (!atual.emAndamento && atual.original === r.original))
    if (!atual || !feito) return e
    // Num conflito, o que é do usuário continua no arquivo: o aviso fica.
    const depois: Registro = tipo === 'aceitar' ? { ...atual, original: novo }
      : { ...atual, claude: novo, ...(conflito ? { misturado: true } : {}) }
    const acabou = tipo === 'aceitar' ? novo === antes : novo === r.original
    return {
      ...e,
      ultima: { tipo, itens: [{ registro: r, ...(tipo === 'recusar' ? { antes } : {}), depois: novo }] },
      registros: acabou ? e.registros.filter(x => x !== atual) : e.registros.map(x => (x === atual ? depois : x)),
    }
  })
  if (!feito) return parar('o arquivo acabou de mudar; confira o diff de novo')
  return { ok: true, texto: `Bloco ${tipo === 'aceitar' ? 'aceito' : 'recusado'}: ${nome}` }
}

/** Volta a última ação: os arquivos dela retornam à lista de pendências. */
export async function desfazer($: Motor, c: Contexto): Promise<Resultado> {
  const { ultima } = await carregar($, c)
  if (!ultima) return { ok: false, texto: 'Não há nada para desfazer.' }
  const nomes: string[] = []
  const falhas: string[] = []
  const voltaram: Feito[] = []
  for (const f of ultima.itens) {
    const nome = relativo(f.registro.caminho, c.raiz)
    if (ultima.tipo === 'recusar') {
      const versao = await versaoDe($, f.registro.caminho)
      if ((await impressao($, f.registro.caminho)) !== f.depois) {
        falhas.push(`${nome} (mudou depois da recusa)`)
        continue
      }
      const erro = await levarPara($, c, f.registro.caminho, f.antes!, versao).catch(e => String(e?.message ?? e).slice(0, 200))
      if (erro) {
        falhas.push(`${nome} (${erro})`)
        continue
      }
      anotarAcao(f.registro.caminho, f.antes!)
    }
    voltaram.push(f)
  }
  await mudar($, c, e => {
    let registros = e.registros
    nomes.length = 0
    for (const { registro: r, depois } of voltaram) {
      const atual = registros.find(x => chave(x.caminho) === chave(r.caminho))
      if (!atual) registros = [...registros, r]
      // O Claude mexeu de novo depois do aceite: junta as duas mudanças numa só.
      else if (atual.original === depois) {
        registros = registros.map(x => (x === atual ? { ...x, original: r.original, existia: r.existia, ...(r.misturado ? { misturado: true } : {}) } : x))
      } else if (ultima.tipo === 'recusar' && atual.original === r.original) {
        // Recusa de um bloco: o arquivo continuou na lista e volta ao que era.
        registros = registros.map(x => (x === atual ? r : x))
      } else continue
      nomes.push(relativo(r.caminho, c.raiz))
    }
    const { ultima: _, ...resto } = e
    return { ...resto, registros }
  })
  return resumo('Desfeito', nomes, falhas)
}
