import type { ClientSurface } from 'claude-code'
import type { Linha } from './diff.ts'

// Roda na tela, não no motor: desenha as linhas e avisa quais o usuário escolheu.

export type Dados = {
  linhas: Linha[]
  /** Posição da primeira linha deste pedaço na página inteira. */
  base: number
  escolha: { de: number; ate: number } | null
  quebrar: boolean
  /** Largura dos números de linha. */
  numeros: number
}

type Arrasto = { de: number; ate: number } | null

const PALAVRAS = new Set((
  'abstract and as async await break case catch class const continue def default del delete do elif else enum except export extends ' +
  'false False final finally fn for from func function global if impl implements import in interface is lambda let match mut new nil None not null ' +
  'or package pass private protected pub public raise return self static struct super switch this throw throws true True try type typeof undefined use ' +
  'using var void while with yield SELECT FROM WHERE INSERT UPDATE DELETE JOIN'
).split(' '))
const PEDACO = /(\/\/.*|\/\*.*?(?:\*\/|$)|(?:^|\s)#.*|<!--.*?(?:-->|$))|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)|(\b\d[\w.]*\b)|([A-Za-z_$][\w$]*)/g

/** Cores simples para ler melhor; não pretende entender a linguagem. */
function colorir(texto: string): { x: string; cor?: string }[] {
  const saida: { x: string; cor?: string }[] = []
  let fim = 0
  for (const m of texto.matchAll(PEDACO)) {
    const cor = m[1] ? 'inactive' : m[2] ? 'warning' : m[3] ? 'suggestion' : PALAVRAS.has(m[4]!) ? 'merged' : undefined
    if (!cor) continue
    if (m.index > fim) saida.push({ x: texto.slice(fim, m.index) })
    saida.push({ x: m[0], cor })
    fim = m.index + m[0].length
  }
  if (fim < texto.length) saida.push({ x: texto.slice(fim) })
  return saida
}

export default function DiffVisual(dados: Dados, tela: ClientSurface<Arrasto>) {
  const { Box, Text } = tela.elements
  const { linhas, base, numeros, quebrar } = dados
  const margem = numeros * 2 + 5
  const largura = Math.max(20, tela.columns - margem)

  // Com quebra, uma linha do código ocupa várias da tela.
  const visuais: { i: number; x: string; primeira: boolean }[] = []
  linhas.forEach((l, i) => {
    if (!quebrar || tela.columns === 0 || l.x.length <= largura) visuais.push({ i, x: l.x, primeira: true })
    else for (let p = 0; p < l.x.length; p += largura) visuais.push({ i, x: l.x.slice(p, p + largura), primeira: p === 0 })
  })

  const linhaEm = (y: number) => visuais[Math.max(0, Math.min(visuais.length - 1, Math.floor(y)))]?.i ?? 0
  const arrasto = tela.state ?? null
  tela.onPointer(e => {
    if (e.type === 'down' && e.button !== 'right') {
      const i = linhaEm(e.y)
      // Shift estende a escolha que já existe, mesmo vinda de outro pedaço.
      if (e.shift && dados.escolha) tela.post({ de: Math.min(dados.escolha.de, base + i), ate: Math.max(dados.escolha.ate, base + i) })
      else tela.setState({ de: i, ate: i })
    } else if (e.type === 'move' && arrasto && linhaEm(e.y) !== arrasto.ate) {
      tela.setState({ de: arrasto.de, ate: linhaEm(e.y) })
    } else if (e.type === 'up' && arrasto) {
      const fim = linhaEm(e.y)
      const de = base + Math.min(arrasto.de, fim)
      const ate = base + Math.max(arrasto.de, fim)
      tela.setState(null)
      // Clicar de novo na única linha escolhida tira a escolha.
      if (dados.escolha?.de === de && dados.escolha.ate === ate) tela.post({ limpar: true })
      else tela.post({ de, ate })
    }
  })

  const marcada = (i: number) => arrasto
    ? i >= Math.min(arrasto.de, arrasto.ate) && i <= Math.max(arrasto.de, arrasto.ate)
    : dados.escolha !== null && base + i >= dados.escolha.de && base + i <= dados.escolha.ate
  // O desenho tem tamanho máximo: acabando a cota, o resto sai sem cor.
  let cota = linhas.reduce((n, l) => n + l.x.length, 0) < 12000 ? 400 : 0
  const pintar = (x: string) => {
    if (cota <= 0) return [x]
    const partes = colorir(x)
    cota -= partes.length
    return partes.map(p => (p.cor ? h(Text as never, { color: p.cor }, p.x) : p.x))
  }

  return h(Box as never, { flexDirection: 'column', width: '100%' },
    ...visuais.map(({ i, x, primeira }) => {
      const l = linhas[i]!
      const num = (n?: number) => (primeira && n !== undefined ? String(n) : '').padStart(numeros)
      // No Desktop, diffAdded e diffRemoved são cores de texto; as de fundo são as Dimmed.
      const fundo = l.t === '+' ? 'diffAddedDimmed' : l.t === '-' ? 'diffRemovedDimmed' : undefined
      const sinal = l.t === '+' ? { color: 'diffAdded' } : l.t === '-' ? { color: 'diffRemoved' } : { dimColor: true }
      const m = marcada(i)
      if (l.t === '@') return h(Box as never, { height: 1 }, h(Text as never, { dimColor: true, wrap: 'clip' }, '⋯'))
      return h(Box as never, { flexDirection: 'row', height: 1, width: '100%', ...(fundo ? { backgroundColor: fundo } : {}) },
        h(Box as never, { width: margem, flexShrink: 0, ...(m ? { backgroundColor: 'suggestion' } : {}) },
          h(Text as never, { wrap: 'clip', ...(m ? { color: 'inverseText' } : sinal) },
            `${num(l.a)} ${num(l.d)} ${primeira ? l.t : ' '} `)),
        h(Text as never, { wrap: 'clip' }, ...pintar(x)))
    })) as never
}
