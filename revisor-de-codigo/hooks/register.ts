import type { EngineInterface, Register } from 'claude-code'
import { analisar, levarProblemas } from './analise.ts'
import type { Problema } from './analise.ts'
import { garantirExtensao, ligarAoVivo, mostrarRevisao, prepararAoVivo, transmitir } from './aovivo.ts'
import { atualizarPlugin, procurarNovidades, versaoAtual } from './atualizacao.ts'
import type { Atualizacao } from './atualizacao.ts'
import type { Mudanca } from './aovivo.ts'
import { avisar, carregar, contexto, normalizar } from './armazem.ts'
import type { Contexto } from './armazem.ts'
import {
  antesDaEdicao, antesDoComando, aquecer, depoisDaEdicao, depoisDoComando, ignorar, limpar, mudancasDoComando, retomar,
} from './captura.ts'
import type { Antes } from './captura.ts'
import { gravarConfiguracao, lerConfiguracao } from './configuracao.ts'
import { alvoDe, anexarComentario, anexarResposta, perguntar } from './conversa.ts'
import type { Alvo, Turno } from './conversa.ts'
import { abrirNaIde } from './ide.ts'
import { adicionarIde, escolherIde, fecharAjudante, ideEscolhida, ideOuPadrao, listarIdes, removerIde } from './ides.ts'
import type { Ide } from './ides.ts'
import { abrirJanela, gravarPagina } from './janela.ts'
import { desenhar, escolhidoEm } from './painel.ts'
import type { Resposta, Tela } from './painel.ts'
import { gravarTela, lerPedido, limparTelas, linhasDe, pastaDaTela, recolherPedidos } from './ponte.ts'
import type { Pedido } from './ponte.ts'
import { aceitar, decidirBloco, desfazer, recusar } from './revisao.ts'
import type { Bloco, Resultado } from './revisao.ts'
import { semControle } from './texto.ts'
import { montar } from './vista.ts'

type Motor = EngineInterface

const PAINEL = 'revisor'
const TITULO = 'Revisão'

let raizDaTela: string | undefined
let escolhido: string | undefined
let parte = 0
let mensagem: Tela['mensagem']
let ocupado = false
let vista: Tela['vista'] = { itens: [], avisos: [], podeDesfazer: false }
let confirmar: Tela['confirmar']
let linhas: Tela['linhas']
let compor: Tela['compor']
let rascunho = ''
let campo = 0
let respostas: Resposta[] = []
let proximaResposta = 1
/** O que está digitado no campo de cada conversa. */
const continuacoes = new Map<number, string>()
let analise: Tela['analise']
let cancelarAnalise: AbortController | undefined
let configurando = false
/** O chat cuja tela inicial já foi escolhida. */
let chatDaTela: string | undefined
let quebrar = false
let semDesenho = false
let assinatura = ''
let vigiando = false
/** Quando o AMPLIAR foi usado neste chat pela última vez. */
let ampliada: number | undefined
let ouvindo = false
let mostrouRevisao = false
let atualizacao: Atualizacao = { atual: '', novas: [], estado: 'parado', aberta: false }
let procurou = 0
let feitas: string[] = []
let ides: Tela['ides']
/** Muda a cada passo da escolha da IDE: o que ainda estava em curso deixa de valer. */
let passo = 0
let gravacao: Promise<void> = Promise.resolve()
let naFila = false

function redesenhar($: Motor): void {
  $.ui.invalidate('ui.render')
  void publicar($)
}

/** Leva o estado para a janela ampliada e para a IDE, se algum dos dois estiver em uso. */
function publicar($: Motor): Promise<void> {
  // Vários pedidos seguidos viram uma gravação só, sempre com o estado mais novo.
  if (naFila) return gravacao
  naFila = true
  gravacao = gravacao.then(async () => {
    naFila = false
    try {
      const c = await contexto($)
      const { ativo, aoVivo } = await lerConfiguracao($, c)
      if (ampliada === undefined && !aoVivo) return
      await gravarTela($, c, await pastaDaTela($, c), {
        vista, escolhido: itemAtual()?.id, pedido: ampliada ?? 0, mensagem, ocupado, ativo, respostas, analise, feitas,
      })
    } catch (erro) {
      $.ui.log(`revisor-de-codigo: janela: ${String((erro as Error)?.message ?? erro).slice(0, 300)}`, { to: 'debug' })
    }
  })
  return gravacao
}

/** Prepara a revisão dentro da IDE e passa a escutar o que a pessoa decide lá. */
async function prepararNaIde($: Motor, c: Contexto): Promise<void> {
  await prepararAoVivo($, c)
  const pasta = await pastaDaTela($, c)
  await gravarPagina($, pasta)
  await publicar($)
  if (ouvindo) return
  ouvindo = true
  let sinal = 0
  let lendo = false
  const volta = async () => {
    if (lendo) return
    lendo = true
    try {
      const c = await contexto($)
      if (!(await lerConfiguracao($, c)).aoVivo) return
      const pasta = await pastaDaTela($, c)
      const agora = await $.clock.now()
      if (agora - sinal > 4000) {
        sinal = agora
        await $.fs.write(`${pasta}/vivo.json`, String(agora))
        // Com o painel fechado, é esta volta que percebe as edições do usuário.
        void conferir($)
      }
      for (const p of await recolherPedidos($, pasta)) await atender($, p)
    } catch {
      // A próxima volta tenta de novo.
    } finally {
      lendo = false
    }
  }
  await volta()
  $.clock.every(400, () => void volta())
}

let vez: Promise<void> = Promise.resolve()

/** Cumpre um pedido vindo da janela ampliada ou da IDE, um de cada vez. */
function atender($: Motor, bruto: unknown): Promise<void> {
  vez = vez.then(() => atenderUm($, bruto)).catch(() => undefined)
  return vez
}

async function atenderUm($: Motor, bruto: unknown): Promise<void> {
  const lido = lerPedido(bruto)
  if (!lido || feitas.includes(lido.n)) return
  // Uma ação do painel ainda em curso: espera em vez de perder o pedido.
  for (let i = 0; ocupado && i < 200; i++) await $.clock.sleep(50)
  const fim = cumprir($, lido.pedido).catch(erro => {
    mensagem = naoDeu(erro)
  })
  // A IA demora: o pedido vale como recebido, e a resposta aparece quando chegar.
  if (!['perguntar', 'continuar', 'analisar'].includes(lido.pedido.tipo)) await fim
  feitas = [...feitas, lido.n].slice(-30)
  redesenhar($)
}

async function cumprir($: Motor, p: Pedido): Promise<void> {
  const problemas = analise?.estado === 'pronta' ? analise.problemas : []
  switch (p.tipo) {
    case 'aceitar': return agir($, { tipo: 'aceitar', ids: p.ids })
    case 'recusar': return agir($, { tipo: 'recusar', ids: p.ids, mesmoComConflito: p.forcar })
    case 'bloco': return agir($, { tipo: p.decisao, bloco: { id: p.id, n: p.n, versao: p.versao }, mesmoComConflito: p.forcar })
    case 'desfazer': return agir($, { tipo: 'desfazer' })
    case 'comentar':
    case 'perguntar': {
      const item = vista.itens.find(i => i.id === p.id)
      const trecho = p.de !== undefined
      if (!item || (trecho && item.versao !== p.versao)) {
        mensagem = { ok: false, texto: 'O arquivo acabou de mudar. Confira o diff e escolha as linhas de novo.' }
        return
      }
      const alvo = alvoDe(item, trecho ? linhasDe(item).slice(p.de, p.ate! + 1) : [])
      return p.tipo === 'comentar' ? void (await comentar($, alvo, p.texto)) : abrirPergunta($, item.id, alvo, p.texto)
    }
    case 'continuar': return continuar($, p.resposta, p.texto)
    case 'levar-resposta': return levarResposta($, p.resposta)
    case 'fechar-resposta': return fecharResposta($, p.resposta)
    case 'analisar': return fazerAnalise($)
    case 'fechar-analise': return fecharAnalise($)
    case 'levar-problemas': return levarAoChat($, problemas.filter(x => p.problemas.includes(x.id)))
    case 'dispensar-problema': return dispensarProblema($, p.problema)
    case 'ide': return abrirItemNaIde($, p.id, p.linha)
    case 'fechar-mensagem':
      mensagem = undefined
  }
}

function fecharResposta($: Motor, id: number): void {
  continuacoes.delete(id)
  respostas = respostas.filter(r => r.id !== id)
  redesenhar($)
}

function fecharAnalise($: Motor): void {
  const emCurso = cancelarAnalise
  cancelarAnalise = undefined
  analise = undefined
  emCurso?.abort()
  redesenhar($)
}

function dispensarProblema($: Motor, id: number): void {
  if (analise?.estado === 'pronta') analise = { ...analise, problemas: analise.problemas.filter(p => p.id !== id) }
  redesenhar($)
}

function limparEscolha(): void {
  linhas = undefined
  compor = undefined
  confirmar = undefined
  rascunho = ''
  campo++
}

function itemAtual() {
  return vista.itens[escolhidoEm(vista, escolhido)]
}

/** A mesma página que o painel desenha: o diff pode ter encolhido. */
function paginaAtual() {
  const paginas = itemAtual()?.paginas ?? []
  return paginas[Math.min(parte, paginas.length - 1)] ?? []
}

function alvoAtual(): Alvo | undefined {
  const item = itemAtual()
  if (!item) return undefined
  return alvoDe(item, linhas ? paginaAtual().slice(linhas.de, linhas.ate + 1) : [])
}

/** Relê tudo do disco; redesenha só quando algo mudou. */
async function atualizar($: Motor, c: Contexto): Promise<void> {
  const nova = await montar($, c)
  const novaAssinatura = JSON.stringify([c.raiz, { ...nova, itens: nova.itens.map(i => ({ ...i, partes: 0, paginas: 0 })) }])
  if (novaAssinatura === assinatura) return
  const antes = vista.itens.length
  const versaoAntes = itemAtual()?.versao
  const pos = escolhidoEm(vista, escolhido)
  vista = nova
  assinatura = novaAssinatura
  raizDaTela = c.raiz
  if (!vista.itens.some(i => i.id === escolhido)) {
    // O arquivo saiu da lista: segue para o que ficou no lugar dele.
    escolhido = vista.itens[Math.min(pos, vista.itens.length - 1)]?.id
    parte = 0
  }
  // As linhas escolhidas podem não ser mais as mesmas; o texto digitado fica.
  if (itemAtual()?.versao !== versaoAntes) {
    linhas = undefined
    confirmar = undefined
  }
  redesenhar($)
  await publicar($)
  // Abre sozinho na primeira pendência; se o usuário fechar, não insiste.
  if (antes === 0 && vista.itens.length > 0 && (await lerConfiguracao($, c)).ativo) {
    configurando = false
    await $.ui.open({ id: PAINEL, title: TITULO }).catch(() => undefined)
  }
}

/** Uma falha do revisor nunca pode impedir o Claude de trabalhar, mas tem de aparecer. */
async function falhou($: Motor, onde: string, erro: unknown): Promise<void> {
  const texto = `${onde}: ${String((erro as Error)?.message ?? erro).slice(0, 300)}`
  $.ui.log(`revisor-de-codigo: ${texto}`, { to: 'debug' })
  try {
    const c = await contexto($)
    await avisar($, c, 'falha', `Uma mudança pode não ter sido registrada. ${texto}`)
    await atualizar($, c)
  } catch {
    $.ui.toast(`Revisor: ${texto}`)
  }
}

type Acao =
  | { tipo: 'aceitar' | 'recusar'; ids: string[]; mesmoComConflito?: boolean }
  | { tipo: 'aceitar' | 'recusar'; bloco: Bloco; mesmoComConflito?: boolean }
  | { tipo: 'desfazer' }

/** O Claude Code dá erro num clique que passa de 10 s: o que demora continua, mas o clique termina antes. */
async function semPrender($: Motor, tarefa: Promise<void>): Promise<void> {
  await Promise.race([tarefa, $.clock.sleep(8000)])
}

async function agir($: Motor, acao: Acao): Promise<void> {
  if (ocupado) return
  ocupado = true
  confirmar = undefined
  redesenhar($)
  try {
    const c = await contexto($)
    mensagem = acao.tipo === 'desfazer' ? await desfazer($, c)
      : 'bloco' in acao ? await decidirBloco($, c, acao.tipo, acao.bloco, acao.mesmoComConflito)
      : acao.tipo === 'aceitar' ? await aceitar($, c, acao.ids)
        : await recusar($, c, acao.ids, acao.mesmoComConflito)
  } catch (erro) {
    mensagem = naoDeu(erro)
  }
  ocupado = false
  try {
    await atualizar($, await contexto($))
  } catch (erro) {
    await falhou($, 'atualizar painel', erro)
  }
  redesenhar($)
}

function naoDeu(erro: unknown): Resultado {
  return { ok: false, texto: `Não deu certo: ${semControle(String((erro as Error)?.message ?? erro)).slice(0, 300)}` }
}

const VAZIO: Resultado = { ok: false, texto: 'Escreva alguma coisa antes de enviar.' }

async function enviar($: Motor, texto: string): Promise<void> {
  const item = itemAtual()
  const alvo = alvoAtual()
  if (!item || !alvo || !compor) return
  if (compor === 'comentario') {
    // Se o chat recusou, o texto continua no campo.
    if (await comentar($, alvo, texto)) limparEscolha()
    redesenhar($)
    return
  }
  if (texto.trim()) limparEscolha()
  await abrirPergunta($, item.id, alvo, texto)
}

async function comentar($: Motor, alvo: Alvo, texto: string): Promise<boolean> {
  mensagem = texto.trim() ? await anexarComentario($, alvo, texto).catch(naoDeu) : VAZIO
  return mensagem.ok
}

async function abrirPergunta($: Motor, item: string, alvo: Alvo, texto: string): Promise<void> {
  if (!texto.trim()) {
    mensagem = VAZIO
    redesenhar($)
    return
  }
  const id = proximaResposta++
  respostas = [{ id, item, alvo, turnos: [{ pergunta: semControle(texto).trim() }] }, ...respostas].slice(0, 20)
  mensagem = undefined
  await responder($, id)
}

/** Busca a resposta da última pergunta da conversa. */
async function responder($: Motor, id: number): Promise<void> {
  redesenhar($)
  const r = respostas.find(x => x.id === id)
  const item = vista.itens.find(i => i.id === r?.item)
  if (!r) return
  const { pergunta } = r.turnos.at(-1)!
  let fim: Turno
  try {
    if (!item) throw new Error('este arquivo não está mais pendente')
    fim = { pergunta, texto: await perguntar($, await contexto($), item, r.alvo, r.turnos.slice(0, -1), pergunta) }
  } catch (erro) {
    fim = { pergunta, erro: naoDeu(erro).texto }
  }
  respostas = respostas.map(x => (x.id === id ? { ...x, turnos: [...x.turnos.slice(0, -1), fim] } : x))
  redesenhar($)
}

async function continuar($: Motor, id: number, texto: string): Promise<void> {
  const r = respostas.find(x => x.id === id)
  const ultimo = r?.turnos.at(-1)
  if (!r || (ultimo?.texto === undefined && ultimo?.erro === undefined)) return
  const pergunta = semControle(texto).trim()
  if (!pergunta) {
    mensagem = VAZIO
    redesenhar($)
    return
  }
  continuacoes.delete(id)
  mensagem = undefined
  respostas = respostas.map(x => (x.id === id ? { ...x, turnos: [...x.turnos, { pergunta }] } : x))
  await responder($, id)
}

async function levarResposta($: Motor, id: number): Promise<void> {
  const r = respostas.find(x => x.id === id)
  if (!r) return
  mensagem = await anexarResposta($, r.alvo, r.turnos).catch(naoDeu)
  redesenhar($)
}

async function fazerAnalise($: Motor): Promise<void> {
  if (analise?.estado === 'fazendo' || vista.itens.length === 0) return
  const controle = new AbortController()
  cancelarAnalise = controle
  analise = { estado: 'fazendo', arquivos: vista.itens.length }
  redesenhar($)
  let fim: Tela['analise']
  try {
    const c = await contexto($)
    await atualizar($, c)
    fim = await analisar($, c, vista, controle.signal)
  } catch (erro) {
    fim = { estado: 'erro', erro: naoDeu(erro).texto }
  }
  // Cancelada, talvez já com outra em curso: este resultado não vale mais.
  if (cancelarAnalise !== controle) return
  cancelarAnalise = undefined
  analise = fim
  redesenhar($)
}

async function verProblema($: Motor, p: Problema): Promise<void> {
  const item = vista.itens.find(i => i.id === p.item)
  if (!item) return
  escolhido = item.id
  parte = 0
  mensagem = undefined
  limparEscolha()
  const campoDaLinha = item.status === 'apagado' ? 'a' : 'd'
  const pagina = p.linha === undefined ? -1 : item.paginas.findIndex(ls => ls.some(l => l[campoDaLinha] === p.linha))
  if (pagina >= 0) {
    parte = pagina
    const i = item.paginas[pagina]!.findIndex(l => l[campoDaLinha] === p.linha)
    linhas = { de: i, ate: i }
  } else if (p.linha !== undefined) {
    mensagem = { ok: false, texto: `A linha ${p.linha} não aparece no diff atual de ${item.nome}.` }
  }
  redesenhar($)
  // O campo de comentário abre logo abaixo da linha: rolar até ele mostra as duas coisas.
  if (linhas) await $.ui.scroll({ in: PAINEL, to: { key: 'compor-fechar' }, block: 'center' }).catch(() => undefined)
}

async function levarAoChat($: Motor, ps: Problema[]): Promise<void> {
  mensagem = await levarProblemas($, ps).catch(naoDeu)
  redesenhar($)
}

function verNaIde($: Motor, id: string): Promise<void> {
  const pagina = paginaAtual()
  const alvo = (linhas ? pagina.slice(linhas.de) : pagina.filter(l => l.t === '+')).find(l => l.d !== undefined)
  return abrirItemNaIde($, id, alvo?.d ?? 1)
}

async function abrirItemNaIde($: Motor, id: string, linha: number): Promise<void> {
  try {
    const c = await contexto($)
    const r = (await carregar($, c)).registros.find(x => x.id === id)
    const aoVivo = (await lerConfiguracao($, c)).aoVivo
    if (r) mensagem = await abrirNaIde($, c, r.caminho, linha, aoVivo ? await ideEscolhida($, c) : undefined)
  } catch (erro) {
    mensagem = naoDeu(erro)
  }
  redesenhar($)
}

async function ampliar($: Motor): Promise<void> {
  mensagem = { ok: true, texto: 'Abrindo a janela…' }
  redesenhar($)
  try {
    const c = await contexto($)
    if (!/^[A-Z]:/.test(c.raiz)) mensagem = { ok: false, texto: 'A janela ampliada só funciona no Windows.' }
    else {
      await atualizar($, c)
      ampliada = await $.clock.now()
      await publicar($)
      mensagem = await abrirJanela($, c, await pastaDaTela($, c), a => void atender($, a))
    }
  } catch (erro) {
    mensagem = naoDeu(erro)
  }
  redesenhar($)
}

async function alternarAtivo($: Motor): Promise<void> {
  try {
    const c = await contexto($)
    const ativo = !(await lerConfiguracao($, c)).ativo
    await gravarConfiguracao($, c, { ativo, aoVivo: false })
    mensagem = undefined
    fecharIdes($)
    // A primeira foto do projeto pode demorar: vai em segundo plano.
    if (ativo) void iniciar($)
    else await conferir($)
  } catch (erro) {
    mensagem = naoDeu(erro)
  }
  redesenhar($)
}

function fecharIdes($: Motor): void {
  passo++
  ides = undefined
  void fecharAjudante($)
}

/** Ligar começa pela escolha da IDE, com as que existem neste momento. */
async function alternarAoVivo($: Motor): Promise<void> {
  try {
    const c = await contexto($)
    const { ativo, aoVivo } = await lerConfiguracao($, c)
    if (!ativo) return
    mensagem = undefined
    if (!aoVivo && !/^[A-Z]:/.test(c.raiz)) mensagem = { ok: false, texto: 'O AO VIVO só funciona no Windows.' }
    else if (!aoVivo && !ides) return await buscarIdes($)
    else {
      fecharIdes($)
      if (aoVivo) await gravarConfiguracao($, c, { ativo, aoVivo: false })
    }
  } catch (erro) {
    mensagem = naoDeu(erro)
  }
  redesenhar($)
}

async function buscarIdes($: Motor): Promise<void> {
  const meu = ++passo
  mensagem = undefined
  ides = { estado: 'buscando', lista: [] }
  redesenhar($)
  try {
    const lista = await listarIdes($, await contexto($))
    if (passo !== meu) return
    ides = { estado: 'pronta', lista }
  } catch (erro) {
    if (passo !== meu) return
    // Mesmo sem a procura, dá para apontar o programa.
    ides = { estado: 'pronta', lista: [], aviso: naoDeu(erro) }
  }
  redesenhar($)
}

async function usarIde($: Motor, ide: Ide): Promise<void> {
  fecharIdes($)
  const meu = passo
  try {
    const c = await contexto($)
    const { ativo } = await lerConfiguracao($, c)
    if (!ativo) return
    await escolherIde($, c, ide)
    await gravarConfiguracao($, c, { ativo, aoVivo: true })
    mensagem = { ok: true, texto: `Abrindo o ${ide.nome}…${ide.modo === 'extensao' ? ' Se ele estiver fechado, pode levar até 45 segundos.' : ''}` }
    redesenhar($)
    let instalou = false
    if (ide.modo === 'extensao') {
      await prepararNaIde($, c)
      await mostrarRevisao($, c)
      mostrouRevisao = true
      instalou = await garantirExtensao($, ide)
    }
    const pronto = await ligarAoVivo($, c, ide)
    if (instalou && pronto.ok) pronto.texto += ` A extensão foi atualizada: feche e abra o ${ide.nome} se ele já estava aberto.`
    // Pode ter sido desligado ou trocado durante a espera.
    if (passo === meu && (await lerConfiguracao($, c)).aoVivo) mensagem = pronto
  } catch (erro) {
    if (passo === meu) mensagem = naoDeu(erro)
  }
  redesenhar($)
}

async function novaIde($: Motor): Promise<void> {
  if (ides?.estado !== 'pronta') return
  const meu = ++passo
  const antes = ides.lista
  let lista = antes
  mensagem = undefined
  ides = { estado: 'adicionando', lista }
  redesenhar($)
  let aviso: Tela['mensagem']
  try {
    const ide = await adicionarIde($, await contexto($), () => {
      if (passo !== meu) return
      ides = { estado: 'conferindo', lista }
      redesenhar($)
    })
    if (ide) {
      lista = [ide, ...antes.filter(i => i.id !== ide.id)]
      aviso = { ok: true, texto: `${ide.nome} entrou na lista. Clique no nome para usar.` }
    }
  } catch (erro) {
    aviso = naoDeu(erro)
  }
  if (passo !== meu) return
  ides = { estado: 'pronta', lista, ...(aviso ? { aviso } : {}) }
  redesenhar($)
}

async function tirarIde($: Motor, ide: Ide): Promise<void> {
  try {
    await removerIde($, await contexto($), ide)
    if (ides) ides = { ...ides, lista: ides.lista.filter(i => i.id !== ide.id) }
  } catch (erro) {
    mensagem = naoDeu(erro)
  }
  redesenhar($)
}

/** Animar é um extra: uma falha aqui só vai para o registro de depuração. */
async function animar($: Motor, c: Contexto, mudancas: () => Promise<Mudanca[]>): Promise<void> {
  try {
    if (!(await lerConfiguracao($, c)).aoVivo) return
    const ide = await ideOuPadrao($, c)
    if (!ide) return
    const lista = await mudancas()
    if (lista.length === 0) return
    if (ide.modo === 'extensao') {
      await prepararNaIde($, c)
      // Uma vez por sessão: quem fechou a revisão na IDE não a vê voltar a cada mudança.
      if (!mostrouRevisao) await mostrarRevisao($, c)
      mostrouRevisao = true
    }
    await transmitir($, c, ide, lista)
  } catch (erro) {
    $.ui.log(`revisor-de-codigo: ao vivo: ${String((erro as Error)?.message ?? erro).slice(0, 300)}`, { to: 'debug' })
  }
}

/** Procura sozinho de tempos em tempos; uma falha aí não incomoda ninguém. */
async function procurarSozinho($: Motor): Promise<void> {
  const agora = await $.clock.now()
  if (atualizacao.estado !== 'parado' || agora - procurou < 10 * 60 * 1000) return
  procurou = agora
  try {
    const atual = atualizacao.atual || (await versaoAtual($))
    atualizacao = { ...atualizacao, atual }
    const novas = await procurarNovidades($, await contexto($), atual, false)
    if (atualizacao.estado !== 'parado') return
    atualizacao = { ...atualizacao, novas }
  } catch (erro) {
    $.ui.log(`revisor-de-codigo: atualização: ${String((erro as Error)?.message ?? erro).slice(0, 300)}`, { to: 'debug' })
  }
  $.ui.invalidate('ui.render')
}

async function verificarAtualizacao($: Motor): Promise<void> {
  if (atualizacao.estado === 'buscando' || atualizacao.estado === 'atualizando') return
  if (atualizacao.estado === 'pronta') atualizacao = { ...atualizacao, aberta: true }
  else {
    const { resultado: _, ...antes } = atualizacao
    atualizacao = { ...antes, estado: 'buscando', aberta: true }
    $.ui.invalidate('ui.render')
    try {
      const atual = atualizacao.atual || (await versaoAtual($))
      const novas = await procurarNovidades($, await contexto($), atual, true)
      atualizacao = { atual, novas, aberta: true, estado: 'parado',
        ...(novas.length === 0 ? { resultado: { ok: true, texto: `Você já tem a versão mais nova (${atual}).` } } : {}) }
    } catch (erro) {
      atualizacao = { ...atualizacao, estado: 'parado', resultado: { ok: false, texto: `Não deu para verificar: ${naoDeu(erro).texto.replace('Não deu certo: ', '')}. Confira a internet e tente de novo.` } }
    }
  }
  $.ui.invalidate('ui.render')
}

async function instalarAtualizacao($: Motor): Promise<void> {
  const nova = atualizacao.novas[0]?.versao
  if (!nova || atualizacao.estado !== 'parado') return
  const { resultado: _, ...antes } = atualizacao
  atualizacao = { ...antes, estado: 'atualizando' }
  $.ui.invalidate('ui.render')
  try {
    const versao = await atualizarPlugin($, nova)
    atualizacao = { ...atualizacao, estado: 'pronta', resultado: { ok: true, texto: `Versão ${versao} instalada. Recarregue para ela começar a valer neste chat.` } }
  } catch (erro) {
    atualizacao = { ...atualizacao, estado: 'parado', resultado: naoDeu(erro) }
  }
  $.ui.invalidate('ui.render')
}

/** O app não deixa um plugin recarregar os plugins: o comando fica pronto no chat e a pessoa envia. */
async function recarregarPlugin($: Motor): Promise<void> {
  let texto = 'Digite /reload-plugins no chat, ou abra uma sessão nova, para usar a versão nova.'
  try {
    // Um rascunho que já está lá não pode virar parte do comando.
    if (!(await $.prompt.read()).text.trim() && (await $.prompt.fill({ text: '/reload-plugins', mode: 'append' })).isFilled) {
      texto = 'O comando /reload-plugins está no campo do chat. Aperte Enter para usar a versão nova.'
    }
  } catch {
    // Fica a orientação de digitar.
  }
  atualizacao = { ...atualizacao, aberta: true, resultado: { ok: true, texto } }
  $.ui.invalidate('ui.render')
}

async function iniciar($: Motor): Promise<void> {
  try {
    const c = await contexto($)
    const { ativo, aoVivo } = await lerConfiguracao($, c)
    if (!ativo) return
    await avisar($, c, 'falha', undefined)
    await avisar($, c, 'fundo', undefined)
    if (aoVivo) {
      const ide = await ideOuPadrao($, c)
      if (ide?.modo === 'extensao') {
        await prepararNaIde($, c)
        void garantirExtensao($, ide).catch(() => undefined)
      }
    }
    await retomar($, c)
    await atualizar($, c)
    await limpar($, c)
    await limparTelas($, c)
    await aquecer($, c)
    await atualizar($, c)
  } catch (erro) {
    await falhou($, 'iniciar', erro)
  }
}

async function conferir($: Motor): Promise<void> {
  if (ocupado) return
  try {
    await atualizar($, await contexto($))
  } catch {
    // Um arquivo pode estar no meio de uma gravação; a próxima volta relê.
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'revisor', description: 'Abre o painel de revisão das mudanças do Claude', immediate: true })
    const saida = await next(e)
    void iniciar($)
    return saida
  })

  // O Desktop pode se conectar depois do início da sessão.
  on('session.attach', async ($, e, next) => {
    const saida = await next(e)
    // Fora de um chat ativado, `vista` só tem algo se a pessoa abriu o painel.
    if (vista.itens.length > 0 && !configurando) void $.ui.open({ id: PAINEL, title: TITULO }).catch(() => undefined)
    return saida
  })

  on('command.run', { command: 'revisor' }, async $ => {
    await conferir($)
    const { ativo } = await lerConfiguracao($, await contexto($))
    if (!ativo) configurando = true
    redesenhar($)
    await $.ui.open({ id: PAINEL, title: TITULO })
    if (!ativo) return { text: 'O revisor está desativado neste chat. Ative no painel.' }
    return { text: vista.itens.length === 0 ? 'Nenhuma mudança pendente.' : `Mudanças pendentes: ${vista.itens.length}.` }
  })

  on('tool.run', async ($, e, next) => {
    const args = e as unknown as { tool: string; file_path?: string; notebook_path?: string; run_in_background?: boolean }
    const alvo = /^(Edit|Write|MultiEdit|NotebookEdit)$/.test(args.tool) ? (args.file_path ?? args.notebook_path) : undefined
    const comando = args.tool === 'Bash' || args.tool === 'PowerShell' || args.tool === 'Monitor' || args.tool.startsWith('mcp__')
    if (alvo === undefined && !comando) return next(e)

    let c: Contexto | undefined
    let caminho = ''
    let antes: Antes | undefined
    let eraAssim: string | undefined
    try {
      c = await contexto($)
      const { ativo, aoVivo } = await lerConfiguracao($, c)
      if (!ativo) c = undefined
      else if (alvo !== undefined) {
        caminho = normalizar(alvo, normalizar(await $.session.cwd()))
        if (ignorar(caminho, c)) c = undefined
        else eraAssim = await antesDaEdicao($, c, caminho)
      } else antes = await antesDoComando($, c, aoVivo)
    } catch (erro) {
      c = undefined
      await falhou($, 'guardar original', erro)
    }

    try {
      return await next(e)
    } finally {
      if (c) {
        try {
          const feito = c
          const comando = antes
          if (comando) {
            await depoisDoComando($, feito, comando)
            await animar($, feito, () => mudancasDoComando($, feito, comando))
          } else {
            const depois = await depoisDaEdicao($, feito, caminho)
            if (eraAssim !== undefined && depois !== eraAssim) {
              const mudanca = { caminho, antes: eraAssim, depois }
              await animar($, feito, async () => [mudanca])
            }
          }
          if (args.run_in_background === true || args.tool === 'Monitor') {
            await avisar($, c, 'fundo',
              'O Claude iniciou um comando em segundo plano. O que ele gravar depois pode não aparecer aqui.')
          }
          await atualizar($, c)
        } catch (erro) {
          await falhou($, 'registrar mudança', erro)
        }
      }
    }
  })

  on('ui.render', { component: 'Pane', requestId: PAINEL }, async ($, e) => {
    const c = await contexto($)
    if (raizDaTela !== c.raiz) await atualizar($, c)
    if (!vigiando) {
      vigiando = true
      // Percebe edições do usuário e de outras sessões com o painel aberto.
      $.clock.every(2000, () => conferir($))
      $.clock.every(60000, () => void procurarSozinho($))
      void procurarSozinho($)
    }
    const config = await lerConfiguracao($, c)
    const chat = await $.session.id()
    if (chatDaTela !== chat) {
      chatDaTela = chat
      configurando = !config.ativo
    }
    const ui = $.ui.resolve(e)
    const tela: Tela = {
      vista, escolhido, parte, mensagem, ocupado, confirmar, linhas, compor, campo, respostas, analise, config, configurando, quebrar, atualizacao, ides,
      ide: configurando ? await ideEscolhida($, c) : undefined,
      alvo: alvoAtual(), simples: semDesenho || e.surface !== 'desktop', colunas: e.props.bodyColumns,
    }
    return desenhar(ui, tela, {
      escolher: id => {
        escolhido = id
        parte = 0
        mensagem = undefined
        limparEscolha()
        redesenhar($)
      },
      irParaParte: n => {
        parte = n
        limparEscolha()
        redesenhar($)
      },
      aceitar: ids => semPrender($, agir($, { tipo: 'aceitar', ids })),
      recusar: (ids, mesmoComConflito = false) => semPrender($, agir($, { tipo: 'recusar', ids, mesmoComConflito })),
      bloco: (tipo, bloco, mesmoComConflito = false) => agir($, { tipo, bloco, mesmoComConflito }),
      desfazer: () => agir($, { tipo: 'desfazer' }),
      confirmar: o => {
        confirmar = o
        redesenhar($)
      },
      fecharMensagem: () => {
        mensagem = undefined
        redesenhar($)
      },
      ampliar: () => semPrender($, ampliar($)),
      ativar: () => alternarAtivo($),
      aoVivo: () => semPrender($, alternarAoVivo($)),
      buscarIdes: () => semPrender($, buscarIdes($)),
      fecharIdes: () => {
        fecharIdes($)
        redesenhar($)
      },
      usarIde: ide => semPrender($, usarIde($, ide)),
      adicionarIde: () => semPrender($, novaIde($)),
      removerIde: ide => tirarIde($, ide),
      configurar: abrir => {
        configurando = abrir
        mensagem = undefined
        redesenhar($)
        if (!abrir) void conferir($)
      },
      verificarAtualizacao: () => semPrender($, verificarAtualizacao($)),
      fecharAtualizacao: () => {
        atualizacao = { ...atualizacao, aberta: false }
        $.ui.invalidate('ui.render')
      },
      atualizarPlugin: () => semPrender($, instalarAtualizacao($)),
      recarregarPlugin: () => recarregarPlugin($),
      quebrar: () => {
        quebrar = !quebrar
        redesenhar($)
      },
      limparLinhas: () => {
        limparEscolha()
        redesenhar($)
      },
      compor: o => {
        compor = o
        rascunho = ''
        campo++
        redesenhar($)
      },
      digitar: t => {
        rascunho = t
      },
      enviar: t => semPrender($, enviar($, t ?? rascunho)),
      digitarContinuacao: (id, t) => {
        continuacoes.set(id, t)
      },
      continuar: (id, t) => semPrender($, continuar($, id, t ?? continuacoes.get(id) ?? '')),
      fecharResposta: id => fecharResposta($, id),
      levarResposta: id => levarResposta($, id),
      ide: id => semPrender($, verNaIde($, id)),
      analisar: () => semPrender($, fazerAnalise($)),
      fecharAnalise: () => fecharAnalise($),
      paginaDaAnalise: n => {
        if (analise?.estado === 'pronta') analise = { ...analise, pagina: n }
        redesenhar($)
      },
      verProblema: p => verProblema($, p),
      levarProblemas: ps => levarAoChat($, ps),
      dispensarProblema: id => dispensarProblema($, id),
    })
  })

  // Linhas escolhidas com o mouse no diff.
  on('ui.message', { component: 'Pane', requestId: PAINEL }, async ($, e, next) => {
    const d = e.data as { de?: unknown; ate?: unknown; limpar?: unknown }
    const total = paginaAtual().length
    if (d?.limpar === true) limparEscolha()
    else if (Number.isInteger(d?.de) && Number.isInteger(d?.ate) && (d.de as number) >= 0 && (d.ate as number) < total) {
      linhas = { de: d.de as number, ate: d.ate as number }
    }
    redesenhar($)
    return next(e)
  })

  // O desenho próprio falhou: volta para o diff nativo.
  on('ui.fault', { component: 'Pane', requestId: PAINEL }, async ($, e, next) => {
    semDesenho = true
    $.ui.log(`revisor-de-codigo: diff próprio falhou: ${JSON.stringify(e).slice(0, 500)}`, { to: 'debug' })
    return next(e)
  })
}
