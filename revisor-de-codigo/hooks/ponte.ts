import type { EngineInterface } from 'claude-code'
import type { Analise } from './analise.ts'
import type { Contexto } from './armazem.ts'
import type { Linha } from './diff.ts'
import type { Resposta } from './painel.ts'
import type { Resultado } from './revisao.ts'
import type { Item, Vista } from './vista.ts'

// O que a janela do AMPLIAR e a do VS Code mostram, e o que elas pedem de volta.
// Cada chat tem a sua pasta: comentários e respostas são dele.

type Motor = EngineInterface

export type Foto = {
  vista: Vista
  escolhido: string | undefined
  /** Muda a cada AMPLIAR, para a janela seguir o arquivo do painel. */
  pedido: number
  mensagem: Resultado | undefined
  ocupado: boolean
  ativo: boolean
  respostas: Resposta[]
  analise: Analise | undefined
  /** Os últimos pedidos já atendidos. */
  feitas: string[]
}

export type Pedido =
  | { tipo: 'aceitar'; ids: string[] }
  | { tipo: 'recusar'; ids: string[]; forcar: boolean }
  | { tipo: 'bloco'; decisao: 'aceitar' | 'recusar'; id: string; n: number; versao: string; forcar: boolean }
  | { tipo: 'comentar' | 'perguntar'; id: string; versao: string; de?: number; ate?: number; texto: string }
  | { tipo: 'continuar'; resposta: number; texto: string }
  | { tipo: 'levar-resposta' | 'fechar-resposta'; resposta: number }
  | { tipo: 'levar-problemas'; problemas: number[] }
  | { tipo: 'dispensar-problema'; problema: number }
  | { tipo: 'ide'; id: string; linha: number }
  | { tipo: 'desfazer' | 'analisar' | 'fechar-analise' | 'fechar-mensagem' }

const MAX_TEXTO = 100000

/** Confere campo por campo: o que chega de fora nunca é usado como veio. */
export function lerPedido(bruto: unknown): { n: string; pedido: Pedido } | undefined {
  const p = bruto as Record<string, unknown> | null
  if (typeof p !== 'object' || p === null || typeof p['n'] !== 'string' || !/^[\w-]{1,64}$/.test(p['n'])) return undefined
  const texto = (v: unknown, max = 1000): v is string => typeof v === 'string' && v.length <= max
  const inteiro = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0
  const lista = <T>(v: unknown, cada: (x: unknown) => x is T): v is T[] => Array.isArray(v) && v.length > 0 && v.length <= 10000 && v.every(cada)
  const { n, tipo, id, ids, versao, de, ate, resposta, problema, problemas, linha, decisao, bloco } = p as Record<string, any>
  const forcar = p['forcar'] === true
  const com = (pedido: Pedido) => ({ n: n as string, pedido })
  switch (tipo) {
    case 'aceitar':
      return lista(ids, (x): x is string => texto(x)) ? com({ tipo, ids }) : undefined
    case 'recusar':
      return lista(ids, (x): x is string => texto(x)) ? com({ tipo, ids, forcar }) : undefined
    case 'bloco':
      return (decisao === 'aceitar' || decisao === 'recusar') && texto(id) && inteiro(bloco) && texto(versao)
        ? com({ tipo, decisao, id, n: bloco, versao, forcar }) : undefined
    case 'comentar':
    case 'perguntar': {
      if (!texto(id) || !texto(versao) || !texto(p['texto'], MAX_TEXTO)) return undefined
      if (de === undefined && ate === undefined) return com({ tipo, id, versao, texto: p['texto'] })
      return inteiro(de) && inteiro(ate) && de <= ate ? com({ tipo, id, versao, de, ate, texto: p['texto'] }) : undefined
    }
    case 'continuar':
      return inteiro(resposta) && texto(p['texto'], MAX_TEXTO) ? com({ tipo, resposta, texto: p['texto'] }) : undefined
    case 'levar-resposta':
    case 'fechar-resposta':
      return inteiro(resposta) ? com({ tipo, resposta }) : undefined
    case 'levar-problemas':
      return lista(problemas, inteiro) ? com({ tipo, problemas }) : undefined
    case 'dispensar-problema':
      return inteiro(problema) ? com({ tipo, problema }) : undefined
    case 'ide':
      return texto(id) && inteiro(linha) ? com({ tipo, id, linha }) : undefined
    case 'desfazer':
    case 'analisar':
    case 'fechar-analise':
    case 'fechar-mensagem':
      return com({ tipo })
    default:
      return undefined
  }
}

/** As linhas de um item, na ordem em que as janelas as mostram. */
export const linhasDe = (item: Item): Linha[] => item.paginas.flat()

export async function idDoChat($: Motor): Promise<string> {
  return (await $.session.id()).replace(/[^\w-]+/g, '-')
}

export async function pastaDaTela($: Motor, c: Contexto): Promise<string> {
  return `${c.pasta}/telas/${await idDoChat($)}`
}

// Acima disto a página ficaria pesada demais.
const LIMITE = 3_000_000
const partida = crypto.randomUUID().slice(0, 8)
let contagem = 0
const gravados = new Map<string, { dados: string; versao: string; estado: string }>()

export async function gravarTela($: Motor, c: Contexto, pasta: string, foto: Foto): Promise<void> {
  let resta = LIMITE
  const itens = foto.vista.itens.map(item => {
    const { id, nome, status, conflito, emAndamento, adicionadas, removidas, semDiff, notas, blocos, versao } = item
    const linhas = linhasDe(item)
    const tamanho = linhas.reduce((n, l) => n + l.x.length + 40, 0)
    const cabe = tamanho <= resta
    if (cabe) resta -= tamanho
    return { id, nome, status, conflito, emAndamento, adicionadas, removidas, notas, blocos, versao, linhas: cabe ? linhas : [],
      semDiff: semDiff ?? (cabe ? undefined : 'Há mudanças demais para mostrar tudo nesta janela. Veja este arquivo no painel do Claude.') }
  })
  const dados = JSON.stringify({ projeto: c.raiz.split('/').pop(), itens })
  const antes = gravados.get(pasta)
  const versao = antes?.dados === dados ? antes.versao : `${partida}-${++contagem}`
  if (versao !== antes?.versao) await $.fs.write(`${pasta}/dados.json`, `{"versao":"${versao}",${dados.slice(1)}`)
  const { escolhido, pedido, mensagem, ocupado, ativo, respostas, analise, feitas } = foto
  const estado = JSON.stringify({
    versao, escolhido, pedido, mensagem, ocupado, ativo, analise, feitas,
    avisos: foto.vista.avisos, podeDesfazer: foto.vista.podeDesfazer,
    respostas: respostas.map(r => ({ id: r.id, item: r.item, onde: r.alvo.onde, turnos: r.turnos })),
  })
  if (estado !== antes?.estado) await $.fs.write(`${pasta}/estado.json`, estado)
  gravados.set(pasta, { dados, versao, estado })
}

const VALIDADE = 15000

/** Os pedidos que a extensão do VS Code deixou na pasta, na ordem. Os velhos são descartados sem cumprir. */
export async function recolherPedidos($: Motor, pasta: string): Promise<unknown[]> {
  const fila = `${pasta}/acoes`
  if (!(await $.fs.exists(fila))) return []
  const agora = await $.clock.now()
  const saida: unknown[] = []
  const arquivos = (await $.fs.list(fila)).filter(f => /^\d+-\d+\.json$/.test(f.name)).sort((a, b) => (a.name < b.name ? -1 : 1))
  for (const f of arquivos) {
    const caminho = `${fila}/${f.name}`
    const texto = await $.fs.read(caminho).catch(() => undefined)
    // Só cumpre o que conseguiu tirar da fila: nunca duas vezes.
    const tirou = await $.fs.remove(caminho).then(() => true, () => false)
    if (!tirou || texto === undefined || agora - f.mtimeMs > VALIDADE) continue
    try {
      saida.push(JSON.parse(texto))
    } catch {
      // Malformado: ignora.
    }
  }
  return saida
}

/** Apaga o que chats antigos deixaram gravado, que inclui trechos de código. */
export async function limparTelas($: Motor, c: Contexto): Promise<void> {
  const limite = (await $.clock.now()) - 3 * 24 * 3600 * 1000
  const apagar = async (pasta: string) => {
    if (!(await $.fs.exists(pasta))) return
    for (const f of await $.fs.list(pasta)) {
      if (f.kind === 'file' && f.mtimeMs < limite && /^(index\.html|pagina\.js|(dados|estado|vivo)\.json|(dados|versao)\.js)$/.test(f.name)) {
        await $.fs.remove(`${pasta}/${f.name}`).catch(() => undefined)
      }
    }
  }
  // Até a versão 0.8 a janela usava esta pasta.
  await apagar(`${c.pasta}/janela`)
  const telas = `${c.pasta}/telas`
  if (!(await $.fs.exists(telas))) return
  const minha = await idDoChat($)
  for (const d of await $.fs.list(telas)) if (d.kind === 'dir' && d.name !== minha) await apagar(`${telas}/${d.name}`)
}
