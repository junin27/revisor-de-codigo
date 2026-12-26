import type { EngineInterface } from 'claude-code'
import { carregar, copiaDe, impressao, lerBytes, relativo } from './armazem.ts'
import type { Contexto, Impressao, Registro } from './armazem.ts'
import { blocos, comparar, contar, emLinhas, emPaginas, emPartes, trechos } from './diff.ts'
import type { Linha } from './diff.ts'
import { decodificar, linhas, quebraDeLinha } from './texto.ts'
import type { Decodificado } from './texto.ts'

type Motor = EngineInterface

export const LIMITE_DIFF = 1024 * 1024

export type Item = {
  id: string
  nome: string
  status: 'novo' | 'modificado' | 'apagado'
  conflito: boolean
  emAndamento: boolean
  adicionadas: number
  removidas: number
  /** Por que não há diff para mostrar. */
  semDiff?: string
  notas: string[]
  /** Texto em formato diff, para onde o desenho próprio não existe. */
  partes: string[]
  paginas: Linha[][]
  /** Quantos blocos podem ser decididos um a um; 0 quando só o arquivo inteiro. */
  blocos: number
  /** Muda quando o conteúdo muda. */
  versao: string
}

export type Vista = { itens: Item[]; avisos: string[]; podeDesfazer: boolean }

type Calculo = Pick<Item, 'adicionadas' | 'removidas' | 'semDiff' | 'notas' | 'partes' | 'paginas' | 'blocos'>
const calculos = new Map<string, Calculo>()

export async function montar($: Motor, c: Contexto): Promise<Vista> {
  const estado = await carregar($, c)
  const itens: Item[] = []
  for (const r of estado.registros) {
    const agora = await impressao($, r.caminho)
    if (agora === r.original) continue
    const chaveCalculo = `${r.original}|${agora}`
    let calculo = calculos.get(chaveCalculo)
    if (!calculo) {
      calculo = await calcular($, c, r, agora).catch((erro): Calculo => ({
        adicionadas: 0, removidas: 0, notas: [], partes: [], paginas: [], blocos: 0,
        semDiff: `Não foi possível montar o diff: ${String(erro?.message ?? erro).slice(0, 200)}`,
      }))
      if (calculos.size > 300) calculos.clear()
      if (!calculo.semDiff?.startsWith('Não foi')) calculos.set(chaveCalculo, calculo)
    }
    itens.push({
      id: r.id,
      nome: relativo(r.caminho, c.raiz),
      status: !r.existia ? 'novo' : agora === 'ausente' ? 'apagado' : 'modificado',
      conflito: !r.emAndamento && (r.misturado === true || agora !== r.claude),
      emAndamento: r.emAndamento === true,
      versao: chaveCalculo,
      ...calculo,
    })
  }
  itens.sort((a, b) => (a.nome < b.nome ? -1 : 1))
  return { itens, avisos: Object.values(estado.avisos), podeDesfazer: estado.ultima !== undefined }
}

async function ler($: Motor, caminho: string, marca: Impressao): Promise<Decodificado | 'grande'> {
  if (marca === 'ausente') return { tipo: 'texto', texto: '', codificacao: '' }
  if (marca.startsWith('grande:')) return 'grande'
  const bytes = await lerBytes($, caminho)
  const lido = decodificar(bytes)
  return lido.tipo === 'texto' && bytes.length > LIMITE_DIFF ? 'grande' : lido
}

async function calcular($: Motor, c: Contexto, r: Registro, agora: Impressao): Promise<Calculo> {
  const nada = { adicionadas: 0, removidas: 0, notas: [], partes: [], paginas: [], blocos: 0 }
  const a = await ler($, copiaDe(c, r.original), r.original)
  const b = await ler($, r.caminho, agora)
  if (a === 'grande' || b === 'grande') {
    return { ...nada, semDiff: 'Arquivo muito grande para mostrar o diff. Você ainda pode aceitar ou recusar.' }
  }
  if (a.tipo === 'binario' || b.tipo === 'binario') {
    return { ...nada, semDiff: 'Arquivo binário: o diff não é mostrado. Você ainda pode aceitar ou recusar.' }
  }
  const ops = comparar(linhas(a.texto), linhas(b.texto))
  const notas: string[] = []
  if (a.codificacao && b.codificacao && a.codificacao !== b.codificacao) {
    notas.push(`A codificação mudou: ${a.codificacao} → ${b.codificacao}`)
  }
  const qa = quebraDeLinha(a.texto)
  const qb = quebraDeLinha(b.texto)
  if (qa !== qb && qa !== 'nenhuma' && qb !== 'nenhuma') notas.push(`As quebras de linha mudaram: ${qa} → ${qb}`)
  const lista = trechos(ops)
  const partes = emPartes(lista)
  if (partes.length === 0) {
    return { ...nada, notas, semDiff: notas.length ? 'O texto é o mesmo.' : 'O arquivo está vazio.' }
  }
  const { de, total } = blocos(ops)
  // Um bloco só é o arquivo inteiro. Com codificações diferentes, misturar os lados estragaria o texto.
  const separaveis = total > 1 && a.codificacao === b.codificacao ? total : 0
  return { ...contar(ops), notas, partes, paginas: emPaginas(emLinhas(lista, separaveis ? de : [])), blocos: separaveis }
}
