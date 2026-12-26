// Conta da animação, separada do VS Code para poder ser testada sozinha.

const linhasDe = t => t.match(/[^\n]*\n|[^\n]+$/g) ?? []

/** Quantos caracteres digitar por passo: textos longos vão mais rápido, sem passar de `maximo`. */
function porPasso(total, passoMs, naFila = 0) {
  const duracao = Math.min(7000, Math.max(500, total * 6)) / (1 + naFila)
  return Math.max(1, Math.ceil(total / Math.max(1, duracao / passoMs)))
}

/** Os quadros da digitação: texto na tela, linha do cursor e linhas novas até ali. */
function* quadros(antes, trocas, passoMs, naFila = () => 0) {
  // `passoMs` diz quanto tempo o último quadro levou: tela lenta não alonga a animação.
  const linhas = linhasDe(antes)
  const total = trocas.reduce((n, t) => n + t.inserir.length, 0)
  const novas = []
  for (const t of trocas) {
    const inicio = linhas.slice(0, t.linha).join('')
    const fim = linhas.slice(t.linha + t.remover).join('')
    let feito = 0
    do {
      feito = Math.min(t.inserir.length, feito + porPasso(total, passoMs(), naFila()))
      const parcial = t.inserir.slice(0, feito)
      const cursor = t.linha + (parcial.match(/\n/g)?.length ?? 0) - (feito === t.inserir.length && parcial.endsWith('\n') ? 1 : 0)
      const quebra = parcial && !parcial.endsWith('\n') && fim ? '\n' : ''
      yield {
        texto: inicio + parcial + quebra + fim,
        cursor: Math.max(0, cursor),
        novas: t.inserir ? [...novas, [t.linha, Math.max(t.linha, cursor)]] : [...novas],
      }
    } while (feito < t.inserir.length)
    const inseridas = linhasDe(t.inserir)
    if (inseridas.length) novas.push([t.linha, t.linha + inseridas.length - 1])
    linhas.splice(t.linha, t.remover, ...inseridas)
  }
}

module.exports = { quadros, porPasso }
