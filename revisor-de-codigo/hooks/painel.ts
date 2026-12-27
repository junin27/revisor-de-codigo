import type { Analise, Problema } from './analise.ts'
import type { Atualizacao } from './atualizacao.ts'
import type { Configuracao } from './configuracao.ts'
import type { Alvo, Turno } from './conversa.ts'
import type { Linha } from './diff.ts'
import { svg } from './icones.ts'
import type { Icone } from './icones.ts'
import type { Ide } from './ides.ts'
import type { Bloco } from './revisao.ts'
import type { Item, Vista } from './vista.ts'

// Só desenha: recebe os dados e as ações prontas, sem tocar no motor.

export type Escolha = { de: number; ate: number }

export type Resposta = { id: number; item: string; alvo: Alvo; turnos: Turno[] }

export type Tela = {
  vista: Vista
  escolhido: string | undefined
  parte: number
  mensagem: { ok: boolean; texto: string } | undefined
  ocupado: boolean
  /** Pedindo confirmação antes de uma ação que descarta mudanças. */
  confirmar: 'tudo' | 'conflito' | Bloco | undefined
  /** Linhas escolhidas, contadas na parte que está na tela. */
  linhas: Escolha | undefined
  compor: 'comentario' | 'pergunta' | undefined
  alvo: Alvo | undefined
  /** Muda para esvaziar o campo de texto. */
  campo: number
  respostas: Resposta[]
  analise: Analise | undefined
  /** Escolhas deste chat. */
  config: Configuracao
  /** Mostrando a tela de configuração no lugar da revisão. */
  configurando: boolean
  atualizacao: Atualizacao
  /** A escolha da IDE, enquanto está aberta. */
  ides: { estado: 'buscando' | 'pronta' | 'adicionando' | 'conferindo'; lista: Ide[]; aviso?: { ok: boolean; texto: string } } | undefined
  /** A última IDE escolhida. */
  ide: Ide | undefined
  quebrar: boolean
  /** O desenho próprio do diff falhou ou não existe nesta tela. */
  simples: boolean
  colunas: number
}

export type Acoes = {
  escolher: (id: string) => void
  irParaParte: (n: number) => void
  aceitar: (ids: string[]) => Promise<void>
  recusar: (ids: string[], mesmoComConflito?: boolean) => Promise<void>
  bloco: (tipo: 'aceitar' | 'recusar', bloco: Bloco, mesmoComConflito?: boolean) => Promise<void>
  desfazer: () => Promise<void>
  confirmar: (o: Tela['confirmar']) => void
  fecharMensagem: () => void
  ampliar: () => Promise<void>
  ativar: () => Promise<void>
  aoVivo: () => Promise<void>
  buscarIdes: () => Promise<void>
  fecharIdes: () => void
  usarIde: (ide: Ide) => Promise<void>
  /** Abre a janela do Windows para apontar o programa. */
  adicionarIde: () => Promise<void>
  removerIde: (ide: Ide) => Promise<void>
  configurar: (abrir: boolean) => void
  verificarAtualizacao: () => Promise<void>
  fecharAtualizacao: () => void
  atualizarPlugin: () => Promise<void>
  recarregarPlugin: () => Promise<void>
  quebrar: () => void
  limparLinhas: () => void
  compor: (o: Tela['compor']) => void
  digitar: (texto: string) => void
  enviar: (texto?: string) => Promise<void>
  fecharResposta: (id: number) => void
  levarResposta: (id: number) => Promise<void>
  digitarContinuacao: (id: number, texto: string) => void
  continuar: (id: number, texto?: string) => Promise<void>
  ide: (id: string) => Promise<void>
  analisar: () => Promise<void>
  /** Cancela a que está em curso ou tira o resultado da tela. */
  fecharAnalise: () => void
  paginaDaAnalise: (n: number) => void
  verProblema: (p: Problema) => Promise<void>
  levarProblemas: (ps: Problema[]) => Promise<void>
  dispensarProblema: (id: number) => void
}

const COR = { novo: 'success', modificado: 'warning', apagado: 'error' } as const
const MAX_NA_LISTA = 60
const VERDE = '#1f8a4c'
const VERMELHO = '#c93a3a'
const AZUL = '#2f6fd0'

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`

export function escolhidoEm(vista: Vista, id: string | undefined): number {
  return Math.max(0, vista.itens.findIndex(i => i.id === id))
}

type Ui = any

/** Botão em maiúsculas com ícone; `cor` pinta o fundo. */
function botao(ui: Ui, key: string, icone: Icone, rotulo: string, onPress: () => unknown, cor?: string): unknown {
  const { Box, Text, Button, Svg } = ui
  const label = rotulo.toLocaleUpperCase('pt-BR')
  // O terminal não desenha SVG: fica o botão comum.
  if (!Svg) return h(Button, { key, label, onPress, ...(cor === VERDE ? { variant: 'primary' } : {}) })
  return h(Button, { key, label, plain: true, onPress },
    h(Box, {
      flexDirection: 'row', alignItems: 'center', gap: 1, paddingX: 1, borderStyle: 'round',
      borderColor: cor ?? 'promptBorder', ...(cor ? { backgroundColor: cor } : {}),
    },
      h(Svg, { source: svg(icone, cor ? '#ffffff' : '#9a9a9a'), alt: ' ', width: 16, height: 16 }),
      h(Text, { weight: 'semibold', wrap: 'clip', ...(cor ? { color: '#ffffff' } : {}) }, label)))
}

const linha = (ui: Ui, ...filhos: unknown[]) =>
  h(ui.Box, { flexDirection: 'row', flexWrap: 'wrap', gap: 1, alignItems: 'center' }, ...filhos)

function pergunta(ui: Ui, texto: string, sim: unknown, nao: unknown): unknown {
  return h(ui.Box, { flexDirection: 'column', gap: 1, borderStyle: 'round', borderColor: 'warning', padding: 1 },
    h(ui.Text, { bold: true, wrap: 'wrap' }, texto), linha(ui, sim, nao))
}

/** Com novidade no GitHub, o botão muda de cor e de texto e ganha um número. */
function botaoDeAtualizacao(ui: Ui, a: Atualizacao, acoes: Acoes): unknown {
  const n = a.novas.length
  if (a.estado === 'pronta') return botao(ui, 'atualizacao', 'atualizar', 'Recarregar plugin', acoes.verificarAtualizacao, AZUL)
  return n > 0 ? botao(ui, 'atualizacao', 'atualizar', `Atualização disponível (${n})`, acoes.verificarAtualizacao, AZUL)
    : botao(ui, 'atualizacao', 'atualizar', 'Verificar atualização', acoes.verificarAtualizacao)
}

function caixaDaAtualizacao(ui: Ui, a: Atualizacao, acoes: Acoes): unknown {
  const { Box, Text } = ui
  if (!a.aberta) return false
  const caixa = (...filhos: unknown[]) =>
    h(Box, { flexDirection: 'column', gap: 1, borderStyle: 'round', borderColor: 'suggestion', padding: 1 }, ...filhos)
  const fechar = (rotulo: string) => botao(ui, 'fechar-atualizacao', 'fechar', rotulo, acoes.fecharAtualizacao)
  const resultado = a.resultado && h(Text, { color: a.resultado.ok ? 'success' : 'error', wrap: 'wrap' }, a.resultado.texto)
  if (a.estado === 'buscando') return caixa(h(Text, { dimColor: true }, 'Procurando atualização no GitHub…'))
  if (a.estado === 'atualizando') return caixa(h(Text, { bold: true }, 'Atualizando…'), h(Text, { dimColor: true, wrap: 'wrap' }, 'Pode levar até um minuto. Suas pendências não mudam.'))
  if (a.estado === 'pronta') {
    return caixa(resultado, linha(ui, botao(ui, 'recarregar-plugin', 'atualizar', 'Recarregar', acoes.recarregarPlugin, AZUL), fechar('Depois')))
  }
  if (a.novas.length === 0) return caixa(resultado, linha(ui, fechar('Fechar')))
  return caixa(
    h(Text, { bold: true, wrap: 'wrap' }, `Tem uma atualização nova: versão ${a.novas[0]!.versao} (a sua é a ${a.atual})`),
    ...a.novas.slice(0, 5).flatMap(n => [
      a.novas.length > 1 && h(Text, { dimColor: true }, `Versão ${n.versao}`),
      ...n.itens.map(i => h(Text, { wrap: 'wrap' }, `• ${i}`))]),
    a.novas.length > 5 && h(Text, { dimColor: true }, `… e mais ${a.novas.length - 5} versões`),
    resultado,
    linha(ui, botao(ui, 'atualizar-plugin', 'atualizar', 'Atualizar agora', acoes.atualizarPlugin, VERDE), fechar('Agora não')))
}

/** Uma função com o interruptor ao lado. */
function interruptor(ui: Ui, titulo: string, explicacao: string, bt: unknown, ...resto: unknown[]): unknown {
  const { Box, Text } = ui
  return h(Box, { flexDirection: 'column', gap: 1, borderStyle: 'round', borderColor: 'promptBorder', padding: 1 },
    h(Box, { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 1 },
      h(Text, { bold: true, wrap: 'wrap' }, titulo), bt),
    h(Text, { dimColor: true, wrap: 'wrap' }, explicacao), ...resto)
}

function grupoDeIdes(ui: Ui, titulo: string, lista: Ide[], ultima: Ide | undefined, acoes: Acoes): unknown {
  const { Box, Text } = ui
  if (lista.length === 0) return false
  return h(Box, { flexDirection: 'column', gap: 1 },
    h(Text, { bold: true, wrap: 'wrap' }, titulo),
    ...lista.map(i => {
      const notas = [i.id === ultima?.id && 'última usada', i.aberta && 'aberta agora', i.adicionada && (i.modo === 'extensao' ? 'mostra o código sendo digitado' : 'só abre o arquivo que mudou')].filter(Boolean)
      return linha(ui, botao(ui, `ide-${i.id}`, 'ide', i.nome, () => acoes.usarIde(i)),
        notas.length > 0 && h(Text, { dimColor: true }, notas.join(' · ')),
        i.adicionada && botao(ui, `tirar-${i.id}`, 'fechar', 'Tirar da lista', () => acoes.removerIde(i)))
    }))
}

function escolhaDaIde(ui: Ui, tela: Tela, acoes: Acoes): unknown {
  const { Box, Text } = ui
  const { estado, lista, aviso } = tela.ides!
  const cancelar = botao(ui, 'fechar-ides', 'fechar', 'Cancelar', acoes.fecharIdes)
  const caixa = (...filhos: unknown[]) =>
    h(Box, { flexDirection: 'column', gap: 1, borderStyle: 'round', borderColor: 'suggestion', padding: 1 }, ...filhos)
  if (estado === 'buscando') return caixa(h(Text, { dimColor: true }, 'Procurando as IDEs deste computador…'), linha(ui, cancelar))
  if (estado === 'adicionando') {
    return caixa(h(Text, { bold: true, wrap: 'wrap' }, 'Escolha o programa ou o atalho da sua IDE na janela do Windows.'), linha(ui, cancelar))
  }
  if (estado === 'conferindo') return caixa(h(Text, { dimColor: true }, 'Conferindo o programa…'), linha(ui, cancelar))
  return caixa(
    aviso && h(Text, { color: aviso.ok ? 'success' : 'error', wrap: 'wrap' }, aviso.texto),
    h(Text, { bold: true, wrap: 'wrap' }, lista.length > 0 ? 'Em qual IDE você quer ver ao vivo?' : 'Nenhuma IDE encontrada neste computador.'),
    grupoDeIdes(ui, 'Adicionadas por você', lista.filter(i => i.adicionada), tela.ide, acoes),
    grupoDeIdes(ui, 'Mostram o código sendo digitado e a revisão ao lado', lista.filter(i => !i.adicionada && i.modo === 'extensao'), tela.ide, acoes),
    grupoDeIdes(ui, 'Só abrem o arquivo que mudou, sem animação', lista.filter(i => !i.adicionada && i.modo === 'arquivo'), tela.ide, acoes),
    h(Text, { dimColor: true, wrap: 'wrap' }, 'A sua não apareceu? Adicione apontando o programa dela.'),
    linha(ui, botao(ui, 'adicionar-ide', 'mais', 'Adicionar outra IDE', acoes.adicionarIde),
      botao(ui, 'buscar-ides', 'atualizar', 'Procurar de novo', acoes.buscarIdes), cancelar))
}

function configuracao(ui: Ui, tela: Tela, topo: unknown[], acoes: Acoes): unknown {
  const { Box, Text } = ui
  const { ativo, aoVivo } = tela.config
  const pendentes = tela.vista.itens.length
  const liga = (key: string, icone: Icone, ligado: boolean, acao: () => unknown) =>
    botao(ui, key, icone, ligado ? 'Ativado' : 'Desativado', acao, ligado ? VERDE : undefined)
  return h(Box, { flexDirection: 'column', gap: 1, width: '100%' },
    h(Text, { bold: true }, 'Tela inicial'),
    h(Text, { dimColor: true, wrap: 'wrap' }, 'Escolha o que o revisor faz neste chat.'),
    ...topo,
    interruptor(ui, 'Revisar as mudanças do Claude',
      'Registra o que o Claude alterar neste chat, para você ver o diff e aceitar ou recusar. Desativado, nada é registrado e não dá para recusar depois.',
      liga('ativar', 'ligar', ativo, acoes.ativar)),
    interruptor(ui, 'Ver ao vivo na IDE',
      ativo ? 'Mostra na sua IDE cada mudança, assim que o Claude termina o arquivo. Ao ligar, você escolhe a IDE. Nas baseadas no VS Code, a extensão "Claude ao vivo" é instalada se faltar.'
        : 'Ative a revisão primeiro para poder usar.',
      ativo && liga('ao-vivo', 'aovivo', aoVivo, acoes.aoVivo),
      ativo && aoVivo && !tela.ides && linha(ui, h(Text, { wrap: 'wrap' }, `IDE: ${tela.ide?.nome ?? 'nenhuma escolhida'}`),
        botao(ui, 'buscar-ides', 'ide', 'Trocar IDE', acoes.buscarIdes)),
      ativo && tela.ides && escolhaDaIde(ui, tela, acoes)),
    pendentes > 0 && !ativo && h(Text, { color: 'warning', wrap: 'wrap' },
      `${plural(pendentes, 'arquivo já registrado neste projeto espera', 'arquivos já registrados neste projeto esperam')} sua decisão.`),
    linha(ui,
      (ativo || pendentes > 0) && botao(ui, 'ir-revisao', 'ver', ativo ? 'Ir para a revisão' : 'Ver pendentes', () => acoes.configurar(false), AZUL),
      botaoDeAtualizacao(ui, tela.atualizacao, acoes)),
    caixaDaAtualizacao(ui, tela.atualizacao, acoes),
    tela.atualizacao.atual && h(Text, { dimColor: true }, `Versão ${tela.atualizacao.atual}`))
}

export function desenhar(ui: Ui, tela: Tela, acoes: Acoes): any {
  const { Box, Text } = ui
  const { itens, avisos, podeDesfazer } = tela.vista
  const pos = escolhidoEm(tela.vista, tela.escolhido)
  const item = itens[pos]

  const topo: unknown[] = avisos.map(aviso => h(Text, { color: 'warning', wrap: 'wrap' }, `⚠ ${aviso}`))
  if (tela.mensagem) {
    topo.push(h(Box, { flexDirection: 'row', gap: 1, alignItems: 'center' },
      h(Box, { flexGrow: 1, flexShrink: 1 },
        h(Text, { color: tela.mensagem.ok ? 'success' : 'error', wrap: 'wrap' }, tela.mensagem.texto)),
      botao(ui, 'fechar-mensagem', 'fechar', 'Fechar', acoes.fecharMensagem)))
  }
  const btDesfazer = podeDesfazer && !tela.ocupado && botao(ui, 'desfazer', 'desfazer', 'Desfazer', acoes.desfazer)
  if (tela.configurando) return configuracao(ui, tela, topo, acoes)
  if (!tela.config.ativo) {
    topo.push(h(Text, { color: 'warning', wrap: 'wrap' }, 'O revisor está desativado neste chat: mudanças novas do Claude não aparecem aqui.'))
  }
  const voltar = h(Box, { flexDirection: 'column', gap: 1 },
    linha(ui, botao(ui, 'configurar', 'inicio', 'Voltar à tela inicial', () => acoes.configurar(true)), botaoDeAtualizacao(ui, tela.atualizacao, acoes)),
    caixaDaAtualizacao(ui, tela.atualizacao, acoes))
  const btAmpliar = botao(ui, 'ampliar', 'ampliar', 'Ampliar', acoes.ampliar)

  if (!item) {
    return h(Box, { flexDirection: 'column', gap: 1, width: '100%' }, voltar, ...topo,
      h(Text, { bold: true }, 'Nenhuma mudança pendente'),
      h(Text, { dimColor: true, wrap: 'wrap' }, 'O que o Claude alterar aparece aqui para você aceitar ou recusar.'),
      linha(ui, btDesfazer))
  }

  const soma = (campo: 'adicionadas' | 'removidas') => itens.reduce((n, i) => n + i[campo], 0)
  const vizinho = (passo: number) => itens[(pos + passo + itens.length) % itens.length]!.id
  const todos = itens.map(i => i.id)
  const comConflito = itens.filter(i => i.conflito).length
  const inicio = Math.max(0, Math.min(pos - MAX_NA_LISTA / 2, itens.length - MAX_NA_LISTA))
  const visiveis = itens.slice(inicio, inicio + MAX_NA_LISTA)

  return h(Box, { flexDirection: 'column', gap: 1, width: '100%' },
    voltar,
    h(Box, { flexDirection: 'row', gap: 1 },
      h(Text, { bold: true }, plural(itens.length, 'arquivo pendente', 'arquivos pendentes')),
      h(Text, { color: 'success' }, `+${soma('adicionadas')}`),
      h(Text, { color: 'error' }, `-${soma('removidas')}`)),
    linha(ui,
      !tela.ocupado && botao(ui, 'aceitar-tudo', 'aceitar', 'Aceitar tudo', () => acoes.aceitar(todos), VERDE),
      !tela.ocupado && botao(ui, 'recusar-tudo', 'recusar', 'Recusar tudo', () => acoes.confirmar('tudo'), VERMELHO),
      tela.analise?.estado !== 'fazendo' && botao(ui, 'analisar', 'analisar', 'Analisar', acoes.analisar, AZUL),
      btDesfazer, btAmpliar),
    tela.confirmar === 'tudo' && pergunta(ui,
      `Recusar as mudanças de ${plural(itens.length, 'arquivo', 'arquivos')}? Os originais serão restaurados e os arquivos novos, apagados.${
        comConflito ? ` ${plural(comConflito, 'arquivo com conflito ficará', 'arquivos com conflito ficarão')} de fora.` : ''}`,
      botao(ui, 'confirmar-tudo', 'recusar', 'Sim, recusar tudo', () => acoes.recusar(todos), VERMELHO),
      botao(ui, 'cancelar', 'fechar', 'Cancelar', () => acoes.confirmar(undefined))),
    ...topo,
    tela.analise && caixaDaAnalise(ui, tela.analise, tela.vista, acoes),
    h(Box, { flexDirection: 'column' },
      inicio > 0 && h(Text, { dimColor: true }, `… ${inicio} antes`),
      ...visiveis.map(i => linhaDaLista(ui, i, i.id === item.id, acoes)),
      inicio + visiveis.length < itens.length &&
        h(Text, { dimColor: true }, `… mais ${itens.length - inicio - visiveis.length}`)),
    h(Box, { flexDirection: 'column', gap: 1, width: '100%' },
      // Junto do nome do arquivo, que é o que estes botões trocam.
      itens.length > 1 && linha(ui,
        botao(ui, 'anterior', 'anterior', 'Arquivo anterior', () => acoes.escolher(vizinho(-1))),
        h(Text, { dimColor: true }, `Arquivo ${pos + 1} de ${itens.length}`),
        botao(ui, 'proxima', 'proxima', 'Próximo arquivo', () => acoes.escolher(vizinho(1)))),
      h(Text, { bold: true, wrap: 'wrap' }, item.nome),
      item.emAndamento || tela.ocupado
        ? h(Text, { dimColor: true }, item.emAndamento ? 'O Claude está editando…' : 'Aguarde…')
        : linha(ui, ...decidir(ui, item, acoes, ''),
            botao(ui, 'comentar', 'comentar', 'Comentar', () => acoes.compor('comentario')),
            botao(ui, 'perguntar', 'perguntar', 'Perguntar à IA', () => acoes.compor('pergunta')),
            item.status !== 'apagado' && botao(ui, 'ide', 'ide', 'Ver na IDE', () => acoes.ide(item.id)),
            !tela.simples && item.semDiff === undefined &&
              botao(ui, 'quebrar', 'quebrar', tela.quebrar ? 'Não quebrar linhas' : 'Quebrar linhas', acoes.quebrar)),
      item.conflito && conflito(ui, item, tela, acoes),
      ...item.notas.map(n => h(Text, { dimColor: true, wrap: 'wrap' }, n)),
      // Sem linhas escolhidas, o campo e as respostas ficam em cima do diff.
      !tela.linhas && composicao(ui, tela, acoes),
      ...tela.respostas.filter(r => r.item === item.id).slice(0, 2).map(r => caixaDeResposta(ui, r, acoes)),
      ...diffDoItem(ui, item, tela, acoes)))
}

const COR_GRAVIDADE = { crítica: 'error', alta: 'error', média: 'warning', baixa: 'suggestion' } as const
const PROBLEMAS_POR_PAGINA = 5

function caixaDaAnalise(ui: Ui, a: Analise, vista: Vista, acoes: Acoes): unknown {
  const { Box, Text } = ui
  const caixa = (...filhos: unknown[]) =>
    h(Box, { flexDirection: 'column', gap: 1, borderStyle: 'round', borderColor: 'suggestion', padding: 1 }, ...filhos)
  if (a.estado === 'fazendo') {
    return caixa(
      h(Text, { bold: true }, `Analisando ${plural(a.arquivos, 'arquivo', 'arquivos')}…`),
      h(Text, { dimColor: true, wrap: 'wrap' }, 'Pode levar alguns minutos e usa o seu plano. A IA não altera nada, e você pode continuar revisando.'),
      linha(ui, botao(ui, 'cancelar-analise', 'fechar', 'Cancelar análise', acoes.fecharAnalise)))
  }
  const fechar = botao(ui, 'fechar-analise', 'fechar', 'Fechar análise', acoes.fecharAnalise)
  if (a.estado === 'erro') return caixa(h(Text, { color: 'error', wrap: 'wrap' }, a.erro), linha(ui, fechar))

  // Só o que ainda está pendente: o arquivo aceito ou recusado leva os problemas dele.
  const valem = a.problemas.filter(p => vista.itens.some(i => i.id === p.item))
  const paginas = Math.max(1, Math.ceil(valem.length / PROBLEMAS_POR_PAGINA))
  const n = Math.min(a.pagina, paginas - 1)
  return caixa(
    h(Text, { bold: true, wrap: 'wrap' }, valem.length > 0 ? `Análise: ${plural(valem.length, 'problema', 'problemas')}`
      : a.problemas.length > 0 ? 'Análise: nenhum problema restante nos arquivos pendentes'
        : `Análise: nenhum problema encontrado em ${plural(a.arquivos, 'arquivo', 'arquivos')}`),
    a.fora.length > 0 && h(Text, { color: 'warning', wrap: 'wrap' },
      `Fora da análise (binário, sem diff ou grande demais): ${a.fora.slice(0, 5).join(', ')}${a.fora.length > 5 ? ` e mais ${a.fora.length - 5}` : ''}`),
    ...valem.slice(n * PROBLEMAS_POR_PAGINA, (n + 1) * PROBLEMAS_POR_PAGINA).map(p => caixaDoProblema(ui, p, vista, acoes)),
    linha(ui,
      n > 0 && botao(ui, 'problemas-anteriores', 'anterior', 'Anteriores', () => acoes.paginaDaAnalise(n - 1)),
      paginas > 1 && h(Text, { dimColor: true }, `${n + 1} de ${paginas}`),
      n < paginas - 1 && botao(ui, 'problemas-seguintes', 'proxima', 'Seguintes', () => acoes.paginaDaAnalise(n + 1)),
      valem.length > 1 && botao(ui, 'levar-problemas', 'comentar', 'Levar todos para o chat', () => acoes.levarProblemas(valem)),
      fechar))
}

function caixaDoProblema(ui: Ui, p: Problema, vista: Vista, acoes: Acoes): unknown {
  const { Box, Text } = ui
  const mudou = vista.itens.find(i => i.id === p.item)?.versao !== p.versao
  return h(Box, { flexDirection: 'column', gap: 1, borderStyle: 'round', borderColor: 'promptBorder', padding: 1 },
    linha(ui,
      h(Text, { bold: true, color: COR_GRAVIDADE[p.gravidade] }, p.gravidade.toLocaleUpperCase('pt-BR')),
      h(Text, { dimColor: true }, p.tipo),
      h(Text, { bold: true, wrap: 'wrap' }, `${p.nome}${p.linha ? ` · linha ${p.linha}` : ''}`)),
    h(Text, { wrap: 'wrap' }, p.problema),
    p.sugestao && h(Text, { wrap: 'wrap' }, h(Text, { bold: true }, 'Sugestão: '), p.sugestao),
    mudou && h(Text, { color: 'warning', wrap: 'wrap' }, 'As mudanças deste arquivo são outras desde a análise; a linha pode não ser mais esta.'),
    linha(ui,
      botao(ui, `ver-problema-${p.id}`, 'ver', 'Ver no diff', () => acoes.verProblema(p)),
      botao(ui, `levar-problema-${p.id}`, 'comentar', 'Levar para o chat', () => acoes.levarProblemas([p])),
      botao(ui, `dispensar-problema-${p.id}`, 'fechar', 'Dispensar', () => acoes.dispensarProblema(p.id))))
}

function decidir(ui: Ui, item: Item, acoes: Acoes, sufixo: string): unknown[] {
  return [
    botao(ui, `aceitar${sufixo}`, 'aceitar', 'Aceitar arquivo', () => acoes.aceitar([item.id]), VERDE),
    !item.conflito && botao(ui, `recusar${sufixo}`, 'recusar', 'Recusar arquivo', () => acoes.recusar([item.id]), VERMELHO),
  ]
}

function conflito(ui: Ui, item: Item, tela: Tela, acoes: Acoes): unknown {
  if (tela.confirmar === 'conflito') {
    return pergunta(ui, 'Restaurar o original descarta as mudanças do Claude e também as suas neste arquivo. Dá para desfazer logo depois.',
      botao(ui, 'confirmar-conflito', 'recusar', 'Sim, restaurar o original', () => acoes.recusar([item.id], true), VERMELHO),
      botao(ui, 'cancelar', 'fechar', 'Cancelar', () => acoes.confirmar(undefined)))
  }
  return h(ui.Box, { flexDirection: 'column', gap: 1, borderStyle: 'round', borderColor: 'warning', padding: 1 },
    h(ui.Text, { color: 'warning', wrap: 'wrap' },
      '⚠ Conflito: você editou este arquivo depois do Claude, e o diff inclui as suas mudanças. O que você quer fazer?'),
    linha(ui,
      botao(ui, 'manter', 'aceitar', 'Manter como está', () => acoes.aceitar([item.id]), VERDE),
      botao(ui, 'restaurar', 'recusar', 'Restaurar o original', () => acoes.confirmar('conflito'), VERMELHO)))
}

function linhaDaLista(ui: Ui, i: Item, atual: boolean, acoes: Acoes): unknown {
  const { Box, Text, Button } = ui
  return h(Box, { flexDirection: 'row', gap: 1, alignItems: 'center' },
    h(Box, { flexGrow: 1, flexShrink: 1 },
      h(Button, { key: `arquivo-${i.id}`, label: `${atual ? '▸ ' : ''}${i.nome}`, plain: true, dimColor: !atual,
        onPress: () => acoes.escolher(i.id) })),
    i.conflito && h(Text, { color: 'warning' }, '⚠ conflito'),
    h(Text, { color: COR[i.status] }, i.status),
    h(Text, { color: 'success' }, `+${i.adicionadas}`),
    h(Text, { color: 'error' }, `-${i.removidas}`))
}

function composicao(ui: Ui, tela: Tela, acoes: Acoes): unknown {
  const { Box, Text, Input } = ui
  const { alvo } = tela
  if (!alvo || (!tela.compor && !tela.linhas)) return false
  const cabeca = linha(ui,
    h(Text, { bold: true, wrap: 'wrap' }, `${alvo.nome} · ${alvo.onde}`),
    tela.compor !== 'comentario' && botao(ui, 'compor-comentario', 'comentar', 'Comentar', () => acoes.compor('comentario')),
    tela.compor !== 'pergunta' && botao(ui, 'compor-pergunta', 'perguntar', 'Perguntar à IA', () => acoes.compor('pergunta')),
    botao(ui, 'compor-fechar', 'fechar', 'Cancelar', tela.linhas ? acoes.limparLinhas : () => acoes.compor(undefined)))
  const ehPergunta = tela.compor === 'pergunta'
  return h(Box, { flexDirection: 'column', gap: 1, borderStyle: 'round', borderColor: 'suggestion', padding: 1 },
    cabeca,
    tela.compor && h(Input, {
      key: `texto-${tela.compor}-${tela.campo}`, rows: 3, autoFocus: true,
      placeholder: ehPergunta ? 'O que você quer saber sobre este código?' : 'O que o Claude deve mudar aqui?',
      submitLabel: ehPergunta ? 'perguntar' : 'anexar',
      onInput: acoes.digitar, onSubmit: (t: string) => acoes.enviar(t),
    }),
    tela.compor && linha(ui,
      botao(ui, 'enviar', 'enviar', ehPergunta ? 'Perguntar' : 'Anexar ao chat', () => acoes.enviar(), AZUL),
      h(Text, { dimColor: true, wrap: 'wrap' }, ehPergunta
        ? 'A resposta aparece aqui e usa o seu plano. A IA não altera nada.'
        : 'O comentário entra no campo do chat; você decide quando enviar.')))
}

// O painel inteiro tem limite de tamanho: cada conversa mostra as trocas mais novas.
const MAX_CONVERSA = 12000

function caixaDeResposta(ui: Ui, r: Resposta, acoes: Acoes): unknown {
  const { Box, Text, Markdown, Input } = ui
  const visiveis: Turno[] = []
  let total = 0
  for (const t of [...r.turnos].reverse()) {
    total += t.pergunta.length + (t.texto ?? t.erro ?? '').length
    if (visiveis.length > 0 && total > MAX_CONVERSA) break
    visiveis.unshift(t)
  }
  const ocultas = r.turnos.length - visiveis.length
  const ultimo = r.turnos.at(-1)!
  const pensando = ultimo.texto === undefined && ultimo.erro === undefined
  const cortar = (t: string) => (t.length > MAX_CONVERSA ? `${t.slice(0, MAX_CONVERSA)}\n\n[cortado aqui; LEVAR PARA O CHAT leva a resposta inteira]` : t)
  return h(Box, { flexDirection: 'column', gap: 1, borderStyle: 'round', borderColor: 'promptBorder', padding: 1 },
    h(Text, { dimColor: true, wrap: 'wrap' }, r.alvo.onde),
    ocultas > 0 && h(Text, { dimColor: true, wrap: 'wrap' },
      `${plural(ocultas, 'pergunta anterior não aparece', 'perguntas anteriores não aparecem')} aqui, para caber no painel.`),
    ...visiveis.map(t => h(Box, { flexDirection: 'column', gap: 1 },
      h(Text, { bold: true, wrap: 'wrap' }, t.pergunta.length > 2000 ? `${t.pergunta.slice(0, 2000)}…` : t.pergunta),
      t.erro !== undefined ? h(Text, { color: 'error', wrap: 'wrap' }, t.erro)
        : t.texto === undefined ? h(Text, { dimColor: true }, 'Pensando…')
          : h(Markdown, { text: cortar(t.texto) }))),
    // A chave muda a cada pergunta para o campo voltar vazio.
    !pensando && h(Input, {
      key: `continuar-texto-${r.id}-${r.turnos.length}`, rows: 2, placeholder: 'Continue perguntando sobre isto…', submitLabel: 'perguntar',
      onInput: (t: string) => acoes.digitarContinuacao(r.id, t), onSubmit: (t: string) => acoes.continuar(r.id, t),
    }),
    linha(ui,
      !pensando && botao(ui, `continuar-${r.id}`, 'enviar', 'Perguntar', () => acoes.continuar(r.id), AZUL),
      r.turnos.some(t => t.texto !== undefined) && botao(ui, `levar-${r.id}`, 'comentar', 'Levar para o chat', () => acoes.levarResposta(r.id)),
      botao(ui, `fechar-${r.id}`, 'fechar', 'Fechar', () => acoes.fecharResposta(r.id))))
}

function diffDoItem(ui: Ui, item: Item, tela: Tela, acoes: Acoes): unknown[] {
  const { Text, Code } = ui
  if (item.semDiff !== undefined) return [h(Text, { color: 'warning', wrap: 'wrap' }, item.semDiff)]
  const total = tela.simples ? item.partes.length : item.paginas.length
  const n = Math.min(tela.parte, total - 1)
  const paginas = (onde: string) => total > 1 && linha(ui,
    h(Text, { color: 'warning' }, `Diff longo: parte ${n + 1} de ${total}`),
    n > 0 && botao(ui, `parte-anterior${onde}`, 'anterior', 'Parte anterior', () => acoes.irParaParte(n - 1)),
    n < total - 1 && botao(ui, `parte-seguinte${onde}`, 'proxima', 'Próxima parte', () => acoes.irParaParte(n + 1)))

  if (tela.simples) return [paginas(''), h(Code, { source: item.partes[n], format: 'diff', path: item.nome })]

  const linhas = item.paginas[n]!
  // O diff se abre em dois pontos: abaixo das linhas escolhidas, como no GitHub,
  // e acima do bloco que espera confirmação.
  const cortes: { em: number; no: unknown }[] = []
  if (tela.linhas) cortes.push({ em: tela.linhas.ate + 1, no: composicao(ui, tela, acoes) })
  const { confirmar } = tela
  if (typeof confirmar === 'object') {
    const em = linhas.findIndex(l => l.b === confirmar.n)
    if (em >= 0) cortes.push({ em, no: confirmarBloco(ui, confirmar, acoes) })
  }
  cortes.sort((a, b) => a.em - b.em)
  const corpo: unknown[] = []
  let de = 0
  for (const { em, no } of [...cortes, { em: linhas.length, no: false }]) {
    if (em > de) corpo.push(regiao(ui, item, tela, acoes, de, em))
    corpo.push(no)
    de = em
  }
  return [
    paginas(''),
    !tela.linhas && !tela.compor && h(Text, { dimColor: true, wrap: 'wrap' },
      'Clique numa linha, ou arraste sobre várias, para comentar ou perguntar só sobre elas.'),
    item.blocos > 0 && h(Text, { dimColor: true, wrap: 'wrap' },
      `${item.blocos} blocos: os botões no canto direito de cada um aceitam ou recusam só ele.`),
    ...corpo,
    paginas('-fim'),
    linhas.length > 30 && !tela.ocupado && !item.emAndamento && linha(ui, ...decidir(ui, item, acoes, '-fim')),
  ]
}

// Cada pedaço desenhado tem limite de tamanho, então o diff vai em blocos.
const LINHAS_POR_BLOCO = 80

/** Recusar num arquivo com conflito pede confirmação, logo acima do bloco. */
function confirmarBloco(ui: Ui, bloco: Bloco, acoes: Acoes): unknown {
  return pergunta(ui, 'Você editou este arquivo depois do Claude, e este bloco pode ter mudanças suas. Recusar mesmo assim?',
    botao(ui, 'confirmar-bloco', 'recusar', 'Sim, recusar o bloco', () => acoes.bloco('recusar', bloco, true), VERMELHO),
    botao(ui, 'cancelar', 'fechar', 'Cancelar', () => acoes.confirmar(undefined)))
}

/** Só os ícones, da altura de uma linha, por cima do canto direito do bloco. */
function botoesDoBloco(ui: Ui, item: Item, n: number, topo: number, acoes: Acoes): unknown {
  const { Box, Button, Svg } = ui
  const bloco: Bloco = { id: item.id, n, versao: item.versao }
  const icone = (tipo: 'aceitar' | 'recusar', cor: string, onPress: () => unknown) =>
    h(Button, { key: `${tipo}-bloco-${n}`, label: `${tipo} bloco ${n}`.toLocaleUpperCase('pt-BR'), plain: true, onPress },
      h(Box, { height: 1, paddingX: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: cor },
        h(Svg, { source: svg(tipo, '#ffffff'), alt: ' ', width: 12, height: 12 })))
  return h(Box, { position: 'absolute', top: topo, right: 1, flexDirection: 'row', gap: 0 },
    icone('aceitar', VERDE, () => acoes.bloco('aceitar', bloco)),
    icone('recusar', VERMELHO, () => (item.conflito ? acoes.confirmar(bloco) : acoes.bloco('recusar', bloco))))
}

function regiao(ui: Ui, item: Item, tela: Tela, acoes: Acoes, de: number, ate: number): unknown {
  const { Box, Client } = ui
  const linhas = item.paginas[Math.min(tela.parte, item.paginas.length - 1)]!
  const numeros = Math.max(3, ...linhas.map(l => String(Math.max(l.a ?? 0, l.d ?? 0)).length))
  const maior = Math.max(...linhas.map(l => l.x.length)) + numeros * 2 + 6
  const blocos: unknown[] = []
  // Quebrada, uma linha longa ocupa várias na tela e também conta no limite.
  const cabem = Math.max(20, tela.colunas - numeros * 2 - 10)
  const altura = (l: Linha) => (tela.quebrar ? Math.max(1, Math.ceil(l.x.length / cabem)) : 1)
  // Uma página que começa no meio de um bloco repete os botões dele.
  const abre = (i: number) => linhas[i]!.b !== undefined && linhas[i]!.b !== linhas[i - 1]?.b
  const decide = !item.emAndamento
  for (let i = de, fim = de; i < ate; i = fim) {
    let alturas = 0
    do alturas += altura(linhas[fim++]!)
    while (fim < ate && !(tela.quebrar && abre(fim)) && alturas + altura(linhas[fim]!) <= LINHAS_POR_BLOCO)
    const pedaco = h(Client, {
      ...(tela.quebrar ? {} : { height: fim - i }),
      key: `diff-${i}`, module: './diff-visual.ts', width: '100%',
      props: { linhas: linhas.slice(i, fim), base: i, escolha: tela.linhas ?? null, quebrar: tela.quebrar, numeros },
    })
    // Com quebra, a altura das linhas varia: os botões se prendem ao pedaço que começa no bloco.
    blocos.push(tela.quebrar && abre(i) && decide
      ? h(Box, { position: 'relative', width: '100%', flexDirection: 'column' }, pedaco, botoesDoBloco(ui, item, linhas[i]!.b!, 0, acoes))
      : pedaco)
  }
  // Sem quebra, o conteúdo tem a largura da maior linha e rola para o lado.
  const rolavel = h(Box, { mono: true, flexDirection: 'column', width: '100%', ...(tela.quebrar ? {} : { overflowX: 'scroll' }) },
    h(Box, { flexDirection: 'column', minWidth: '100%', width: tela.quebrar ? '100%' : Math.max(maior, tela.colunas) }, ...blocos))
  if (tela.quebrar || !decide) return rolavel
  // Fora da parte que rola, para ficarem sempre à vista no canto.
  const inicios = linhas.slice(de, ate).flatMap((l, k) => (abre(de + k) ? [{ n: l.b!, k }] : []))
  if (inicios.length === 0) return rolavel
  return h(Box, { mono: true, position: 'relative', flexDirection: 'column', width: '100%' },
    rolavel, ...inicios.map(({ n, k }) => botoesDoBloco(ui, item, n, k, acoes)))
}
