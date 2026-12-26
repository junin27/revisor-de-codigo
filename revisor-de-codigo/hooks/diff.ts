import { paraTela } from './texto.ts'

export type Op = { tipo: ' ' | '-' | '+'; texto: string }
export type Trecho = { antes: number; depois: number; ops: Op[]; inicio: number }

const MAX_DISTANCIA = 1500

/** Diferença linha a linha (Myers). Muito diferentes: vira uma troca inteira. */
export function comparar(a: string[], b: string[]): Op[] {
  let inicio = 0
  while (inicio < a.length && inicio < b.length && a[inicio] === b[inicio]) inicio++
  let fimA = a.length
  let fimB = b.length
  while (fimA > inicio && fimB > inicio && a[fimA - 1] === b[fimB - 1]) {
    fimA--
    fimB--
  }
  const op = (tipo: Op['tipo']) => (texto: string): Op => ({ tipo, texto })
  return [
    ...a.slice(0, inicio).map(op(' ')),
    ...miolo(a.slice(inicio, fimA), b.slice(inicio, fimB)),
    ...a.slice(fimA).map(op(' ')),
  ]
}

function miolo(a: string[], b: string[]): Op[] {
  const troca = (): Op[] => [
    ...a.map((texto): Op => ({ tipo: '-', texto })),
    ...b.map((texto): Op => ({ tipo: '+', texto })),
  ]
  if (a.length === 0 || b.length === 0) return troca()

  const max = Math.min(a.length + b.length, MAX_DISTANCIA)
  const v = new Int32Array(2 * max + 3)
  const meio = max + 1
  const passos: Int32Array[] = []
  for (let d = 0; d <= max; d++) {
    // Só a faixa que este passo pode ler: memória cresce com d, não com max.
    passos.push(v.slice(meio - d - 1, meio + d + 2))
    for (let k = -d; k <= d; k += 2) {
      const desce = k === -d || (k !== d && v[meio + k - 1]! < v[meio + k + 1]!)
      let x = desce ? v[meio + k + 1]! : v[meio + k - 1]! + 1
      while (x < a.length && x - k < b.length && a[x] === b[x - k]) x++
      v[meio + k] = x
      if (x >= a.length && x - k >= b.length) return voltar(a, b, passos)
    }
  }
  return troca()
}

function voltar(a: string[], b: string[], passos: Int32Array[]): Op[] {
  const ops: Op[] = []
  let x = a.length
  let y = b.length
  for (let d = passos.length - 1; d >= 0; d--) {
    const v = passos[d]!
    const em = (k: number) => v[k + d + 1]!
    const k = x - y
    const desce = k === -d || (k !== d && em(k - 1) < em(k + 1))
    const antesX = d === 0 ? 0 : desce ? em(k + 1) : em(k - 1)
    const antesY = d === 0 ? 0 : antesX - (desce ? k + 1 : k - 1)
    while (x > antesX && y > antesY) {
      ops.push({ tipo: ' ', texto: a[--x]! })
      y--
    }
    if (d === 0) break
    if (desce) ops.push({ tipo: '+', texto: b[--y]! })
    else ops.push({ tipo: '-', texto: a[--x]! })
  }
  return ops.reverse()
}

export function contar(ops: Op[]): { adicionadas: number; removidas: number } {
  let adicionadas = 0
  let removidas = 0
  for (const { tipo } of ops) {
    if (tipo === '+') adicionadas++
    else if (tipo === '-') removidas++
  }
  return { adicionadas, removidas }
}

/**
 * O número do bloco (a partir de 1) de cada linha do diff, ou 0 fora deles.
 * Mudanças separadas por uma única linha igual formam o mesmo bloco.
 */
export function blocos(ops: Op[]): { de: number[]; total: number } {
  const de: number[] = new Array(ops.length).fill(0)
  let total = 0
  let ultima = -3
  ops.forEach((op, i) => {
    if (op.tipo === ' ') return
    if (i - ultima > 2) total++
    else if (i - ultima === 2) de[i - 1] = total
    de[i] = total
    ultima = i
  })
  return { de, total }
}

/** Agrupa as mudanças em trechos com algumas linhas de contexto em volta. */
export function trechos(ops: Op[], contexto = 3): Trecho[] {
  const saida: Trecho[] = []
  let atual: Trecho | undefined
  let antes = 1
  let depois = 1
  let iguais = 0
  ops.forEach((op, i) => {
    if (op.tipo !== ' ') {
      if (!atual) {
        const recuo = Math.min(contexto, iguais)
        atual = { antes: antes - recuo, depois: depois - recuo, ops: ops.slice(i - recuo, i), inicio: i - recuo }
        saida.push(atual)
      }
      atual.ops.push(op)
      iguais = 0
    } else {
      iguais++
      if (atual) {
        atual.ops.push(op)
        if (iguais > contexto * 2) {
          atual.ops.length -= iguais - contexto
          atual = undefined
        }
      }
    }
    if (op.tipo !== '+') antes++
    if (op.tipo !== '-') depois++
  })
  if (atual && iguais > contexto) atual.ops.length -= iguais - contexto
  return saida
}

/** Texto em formato diff, dividido em partes que cabem no painel. */
export function emPartes(lista: Trecho[], limite = 40000): string[] {
  const partes: string[] = []
  let parte = ''
  for (const trecho of lista) {
    let { antes, depois } = trecho
    let corpo: string[] = []
    let tamanho = 0
    let nA = 0
    let nD = 0
    let nMudou = 0
    const fechar = () => {
      // Sobra só de contexto não é um diff válido; fica de fora.
      if (nMudou === 0) return
      // Num lado vazio, o formato diff aponta a linha anterior.
      const cab = `@@ -${nA ? antes : antes - 1},${nA} +${nD ? depois : depois - 1},${nD} @@`
      const texto = `${cab}\n${corpo.join('\n')}\n`
      if (parte && parte.length + texto.length > limite) {
        partes.push(parte)
        parte = ''
      }
      parte += texto
      antes += nA
      depois += nD
      corpo = []
      tamanho = nA = nD = nMudou = 0
    }
    for (const op of trecho.ops) {
      const linha = op.tipo + paraTela(op.texto)
      if (tamanho + linha.length > limite && nMudou > 0) fechar()
      corpo.push(linha)
      tamanho += linha.length + 1
      if (op.tipo !== '+') nA++
      if (op.tipo !== '-') nD++
      if (op.tipo !== ' ') nMudou++
      if (!op.texto.endsWith('\n')) corpo.push('\\ No newline at end of file')
    }
    fechar()
  }
  if (parte) partes.push(parte)
  return partes
}

/** Uma linha do diff pronta para desenhar: a = número antes, d = número depois, b = bloco. */
export type Linha = { t: ' ' | '-' | '+' | '@'; a?: number; d?: number; b?: number; x: string }

export function emLinhas(lista: Trecho[], blocoDe: number[] = []): Linha[] {
  const saida: Linha[] = []
  lista.forEach((trecho, i) => {
    if (i > 0) saida.push({ t: '@', x: '' })
    let { antes, depois } = trecho
    trecho.ops.forEach((op, k) => {
      const n = blocoDe[trecho.inicio + k]
      const b = n ? { b: n } : {}
      const x = paraTela(op.texto).replace(/\t/g, '    ')
      if (op.tipo === ' ') saida.push({ t: ' ', a: antes++, d: depois++, ...b, x })
      else if (op.tipo === '-') saida.push({ t: '-', a: antes++, ...b, x })
      else saida.push({ t: '+', d: depois++, ...b, x })
    })
  })
  return saida
}

// Os botões de um bloco também contam no tamanho do painel.
const PESO_DO_BLOCO = 2000

/** Páginas curtas o bastante para o painel desenhar sem engasgar. */
export function emPaginas(linhas: Linha[], maxLinhas = 300, maxTexto = 40000): Linha[][] {
  const paginas: Linha[][] = []
  let atual: Linha[] = []
  let texto = 0
  for (const l of linhas) {
    const peso = l.x.length + (l.b && l.b !== atual.at(-1)?.b ? PESO_DO_BLOCO : 0)
    if (atual.length && (atual.length >= maxLinhas || texto + peso > maxTexto)) {
      paginas.push(atual)
      atual = []
      texto = 0
    }
    atual.push(l)
    texto += peso
  }
  if (atual.length) paginas.push(atual)
  return paginas
}
