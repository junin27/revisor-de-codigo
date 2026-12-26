import { TRACOS } from './icones.ts'

// A página da revisão, a mesma na janela do AMPLIAR e dentro do VS Code.
// Ela só desenha e pede: quem decide e grava é o mod.

const ESCURO = '--fundo:#1b1c1e;--lado:#222427;--texto:#e4e6e9;--fraco:#969ca4;--borda:#3a3d42;--mais:#1c3325;--menos:#3d2224;--verde:#5cc27a;--vermelho:#f08080;--ambar:#e0b050;--atual:#2c3d57;--palavra:#cba6f0;--frase:#92c5f5;--numero:#f0b27a'
const CLARO = '--fundo:#fff;--lado:#f6f7f8;--texto:#1f2328;--fraco:#5c646d;--borda:#d5d9de;--mais:#e3f6e8;--menos:#fdeaea;--verde:#1a7f37;--vermelho:#c0272d;--ambar:#8a5a00;--atual:#dfeafc;--palavra:#8250b8;--frase:#0a5c9e;--numero:#a04a00'

export const HTML = String.raw`<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'">
<title>Revisão</title>
<style>
:root{color-scheme:light dark;${CLARO}}
@media(prefers-color-scheme:dark){:root{${ESCURO}}}
body.vscode-light{color-scheme:light;${CLARO}}
body.vscode-dark,body.vscode-high-contrast:not(.vscode-high-contrast-light){color-scheme:dark;${ESCURO}}
body.vscode-light,body.vscode-dark,body.vscode-high-contrast{--fundo:var(--vscode-editor-background);--texto:var(--vscode-editor-foreground)}
*{box-sizing:border-box}
[hidden]{display:none!important}
html,body{height:100%}
body{margin:0;padding:0;display:grid;grid-template:auto auto minmax(0,1fr)/minmax(200px,280px) minmax(0,1fr);background:var(--fundo);color:var(--texto);font:14px system-ui,sans-serif}
header,#avisos{grid-column:1/-1}
header{display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:10px 16px;border-bottom:1px solid var(--borda)}
h1{font-size:15px;margin:0 8px 0 0}
#avisos:not(:empty){padding:8px 16px;border-bottom:1px solid var(--borda);display:grid;gap:6px;max-height:30vh;overflow:auto}
.aviso{display:flex;gap:12px;align-items:center;justify-content:space-between;overflow-wrap:anywhere}
button{font:inherit;color:inherit;background:none;border:1px solid var(--borda);border-radius:6px;cursor:pointer}
button:hover{background:var(--atual)} button:focus-visible,textarea:focus-visible{outline:2px solid var(--frase);outline-offset:1px}
button:disabled{opacity:.5;cursor:default}
.b{display:inline-flex;align-items:center;gap:6px;padding:6px 10px;font-size:12px;font-weight:600;white-space:nowrap}
.b svg{width:15px;height:15px;flex:none}
.b.verde,.i.verde{background:#1f8a4c;border-color:#1f8a4c;color:#fff} .b.vermelho,.i.vermelho{background:#c93a3a;border-color:#c93a3a;color:#fff} .b.azul{background:#2f6fd0;border-color:#2f6fd0;color:#fff}
.b.verde:hover,.i.verde:hover{background:#19733f} .b.vermelho:hover,.i.vermelho:hover{background:#ad2f2f} .b.azul:hover{background:#275db0}
nav{overflow:auto;background:var(--lado);border-right:1px solid var(--borda);padding:8px}
nav button{display:block;width:100%;padding:6px 12px;text-align:left;border-color:transparent;margin-bottom:2px;overflow-wrap:anywhere}
nav button[aria-current=true]{background:var(--atual)}
nav small{display:block;margin-top:2px}
main{overflow:auto;position:relative}
.preso{position:sticky;left:0;width:var(--larg,100%)}
.bloco{padding:12px 16px 0;display:grid;gap:10px}
.linha{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
h2{font-size:14px;margin:0;overflow-wrap:anywhere}
p{margin:0;overflow-wrap:anywhere}
.caixa{border:1px solid var(--borda);border-radius:8px;padding:12px;display:grid;gap:10px;background:var(--fundo);min-width:0}
.caixa.ambar{border-color:var(--ambar)}
textarea{width:100%;min-height:72px;resize:vertical;font:inherit;color:inherit;background:var(--lado);border:1px solid var(--borda);border-radius:6px;padding:8px}
pre{margin:0;padding:8px;overflow:auto;background:var(--lado);border-radius:6px;font:13px/1.5 Consolas,ui-monospace,monospace}
code{font-family:Consolas,ui-monospace,monospace;background:var(--lado);border-radius:3px;padding:0 3px}
.texto{white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.5}
#diff{font:13px/20px Consolas,ui-monospace,monospace;width:max-content;min-width:100%;tab-size:4;margin-top:12px;padding-bottom:24px}
#diff.quebrar{width:auto}
.l{display:flex;white-space:pre;cursor:pointer;min-height:20px}
.quebrar .l{white-space:pre-wrap;overflow-wrap:anywhere}
.n{position:sticky;left:0;flex:none;padding:0 10px;color:var(--fraco);background:var(--lado);white-space:pre;user-select:none}
.x{padding:0 12px;min-width:0;flex:1}
.mais{background:var(--mais)} .menos{background:var(--menos)}
.mais .n{color:var(--verde);background:var(--mais)} .menos .n{color:var(--vermelho);background:var(--menos)}
.l:hover .n{text-decoration:underline}
.l.escolhida,.l.escolhida .n{background:var(--atual)}
.salto{color:var(--fraco);padding:2px 16px;background:var(--lado)}
.decide{position:sticky;right:8px;flex:none;display:flex;height:20px;user-select:none}
.i{height:20px;width:30px;padding:0;border-radius:0;display:grid;place-items:center}
.i:first-child{border-radius:4px 0 0 4px} .i:last-child{border-radius:0 4px 4px 0}
.i svg{width:13px;height:13px}
#campo{padding:12px 16px 0}
#diff .preso{font:14px system-ui,sans-serif;padding:8px 16px;white-space:normal;cursor:auto}
dialog{max-width:460px;border:1px solid var(--borda);border-radius:10px;background:var(--fundo);color:var(--texto);padding:20px}
dialog::backdrop{background:#0008}
dialog .linha{margin-top:16px;justify-content:flex-end}
.v{color:var(--verde)} .r{color:var(--vermelho)} .a{color:var(--ambar)} .f{color:var(--fraco)}
.k{color:var(--palavra)} .s{color:var(--frase)} .d{color:var(--numero)} .c{color:var(--fraco);font-style:italic}
@media(max-width:760px){body{grid-template:auto auto auto minmax(0,1fr)/minmax(0,1fr)} nav{border-right:0;border-bottom:1px solid var(--borda);max-height:20vh} header{padding:8px} .bloco{padding:8px 8px 0}}
</style></head><body>
<header id="topo"></header><div id="avisos" role="status"></div>
<nav id="lista" aria-label="Arquivos"></nav>
<main id="corpo" tabindex="-1"><div id="cabeca" class="preso bloco"></div><div id="analise" class="preso bloco" hidden></div><div id="conversa" class="preso bloco"></div><div id="codigo"></div></main>
<dialog id="pergunta"><p id="pergunta-texto"></p><div class="linha" id="pergunta-botoes"></div></dialog>
<script src="pagina.js"></script></body></html>`

export const PROGRAMA = `'use strict'
const TRACOS = ${JSON.stringify(TRACOS)}
` + String.raw`
const vs = typeof acquireVsCodeApi === 'function' ? acquireVsCodeApi() : undefined
const el = id => document.getElementById(id)
const criar = (tipo, classe, texto) => { const e = document.createElement(tipo); if (classe) e.className = classe; if (texto !== undefined) e.textContent = texto; return e }
const caixaCom = (tipo, classe, ...filhos) => { const e = criar(tipo, classe); e.append(...filhos.filter(Boolean)); return e }
const plural = (n, um, varios) => n + ' ' + (n === 1 ? um : varios)
const PALAVRAS = new Set('abstract and as async await break case catch class const continue def default del delete do elif else enum except export extends false False final finally fn for from func function global if impl implements import in interface is lambda let match mut new nil None not null or package pass private protected pub public raise return self static struct super switch this throw throws true True try type typeof undefined use using var void while with yield SELECT FROM WHERE INSERT UPDATE DELETE JOIN'.split(' '))
const PEDACO = /(\/\/.*|\/\*.*?(?:\*\/|$)|(?:^|\s)#.*|<!--.*?(?:-->|$))|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\x60(?:[^\x60\\]|\\.)*\x60)|(\b\d[\w.]*\b)|([A-Za-z_$][\w$]*)/g

let dados, estado, atual, pedido, quebrar = false, ligado = true
/** O pedido que ainda não foi atendido. */
let esperando
/** Linhas escolhidas no arquivo atual, e o que está sendo escrito sobre elas. */
let escolha, compor
/** Erro só desta janela. */
let erro

const item = () => dados && dados.itens.find(x => x.id === atual)

function icone(nome) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2.2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) s.setAttribute(k, v)
  s.innerHTML = TRACOS[nome]
  return s
}

/** 'pede' marca os botões que param enquanto o mod não pode atender. */
function botao(id, nome, rotulo, acao, cor, livre) {
  const b = criar('button', 'b' + (cor ? ' ' + cor : ''))
  b.type = 'button'
  b.dataset.b = id
  if (!livre) b.dataset.pede = ''
  b.append(icone(nome), criar('span', '', rotulo.toLocaleUpperCase('pt-BR')))
  b.onclick = acao
  return b
}

const parado = () => !ligado || esperando !== undefined || !estado || estado.ocupado
function travar() {
  const p = parado()
  for (const b of document.querySelectorAll('[data-pede]')) b.disabled = p
}

// ---------- conversa com o mod

let rapido = 0
function pedir(acao) {
  if (parado()) return
  const n = crypto.getRandomValues(new Uint32Array(3)).join('-')
  esperando = { n, limite: Date.now() + 25000, depois: undefined }
  erro = undefined
  rapido = Date.now() + 8000
  travar()
  const corpo = JSON.stringify({ ...acao, n })
  if (vs) vs.postMessage({ acao: corpo })
  else fetch('acao', { method: 'POST', body: corpo }).then(r => { if (!r.ok) throw 0 }).catch(() => naoFoi('O Claude não recebeu o pedido. Tente de novo.'))
  return new Promise(ok => { esperando.depois = ok })
}

function naoFoi(texto) {
  const e = esperando
  esperando = undefined
  erro = texto
  if (e && e.depois) e.depois(false)
  avisos()
  travar()
}

function receber(novoEstado, novosDados) {
  const antes = item()
  if (novosDados) dados = novosDados
  const primeiro = !estado
  estado = novoEstado
  if (primeiro || pedido !== estado.pedido) { pedido = estado.pedido; if (estado.escolhido) trocar(estado.escolhido) }
  if (!item()) {
    // O arquivo foi decidido: segue para o que ficou no lugar dele.
    const i = Math.min(posicao, dados.itens.length - 1)
    trocar(i >= 0 ? dados.itens[i].id : undefined)
  } else if (antes && antes.versao !== item().versao) escolha = undefined
  if (esperando && estado.feitas.includes(esperando.n)) {
    const e = esperando
    esperando = undefined
    if (e.depois) e.depois(!estado.mensagem || estado.mensagem.ok)
  }
  desenhar()
}

function conexao(sim) {
  if (sim === ligado) return
  ligado = sim
  if (!sim && esperando) naoFoi(undefined)
  desenhar()
}

// ---------- desenho

const desenhado = {}
/** Só refaz a parte cujo conteúdo mudou, para não perder a rolagem nem o que está digitado. */
function parte(id, chave, montar) {
  const c = JSON.stringify(chave)
  if (desenhado[id] === c) return
  desenhado[id] = c
  const foco = document.activeElement && el(id).contains(document.activeElement) ? document.activeElement.dataset.b : undefined
  el(id).replaceChildren(...montar().filter(Boolean))
  if (foco) { const b = el(id).querySelector('[data-b="' + CSS.escape(foco) + '"]'); if (b) b.focus({ preventScroll: true }) }
}

let posicao = 0
function trocar(id) {
  if (id === atual) return
  atual = id
  posicao = Math.max(0, dados.itens.findIndex(x => x.id === id))
  escolha = undefined
  compor = undefined
  el('corpo').scrollTo(0, 0)
}
function ir(id) { trocar(id); desenhar() }

function desenhar() {
  if (!estado || !dados) return
  const it = item(), itens = dados.itens
  posicao = Math.max(0, itens.indexOf(it))
  document.title = !vs && !ligado ? 'Revisão encerrada' : 'Revisão - ' + dados.projeto + (vs ? '' : ' (' + location.pathname.slice(1, 5) + ')')
  const mais = itens.reduce((n, x) => n + x.adicionadas, 0), menos = itens.reduce((n, x) => n + x.removidas, 0)
  const analisando = estado.analise && estado.analise.estado === 'fazendo'
  parte('topo', [itens.length, mais, menos, analisando, estado.podeDesfazer, quebrar, itens.map(x => [x.id, x.conflito])], () => [
    criar('h1', '', itens.length ? plural(itens.length, 'arquivo pendente', 'arquivos pendentes') : 'Nenhuma mudança pendente'),
    itens.length > 0 && criar('span', 'v', '+' + mais), itens.length > 0 && criar('span', 'r', '-' + menos),
    itens.length > 0 && botao('aceitar-tudo', 'aceitar', 'Aceitar tudo', () => pedir({ tipo: 'aceitar', ids: itens.map(x => x.id) }), 'verde'),
    itens.length > 0 && botao('recusar-tudo', 'recusar', 'Recusar tudo', () => {
      const n = itens.filter(x => x.conflito).length
      confirmar('Recusar as mudanças de ' + plural(itens.length, 'arquivo', 'arquivos') + '? Os originais serão restaurados e os arquivos novos, apagados.' +
        (n ? ' ' + plural(n, 'arquivo com conflito ficará', 'arquivos com conflito ficarão') + ' de fora.' : ''), 'Sim, recusar tudo', () => pedir({ tipo: 'recusar', ids: itens.map(x => x.id) }))
    }, 'vermelho'),
    itens.length > 0 && !analisando && botao('analisar', 'analisar', 'Analisar', () => pedir({ tipo: 'analisar' }), 'azul'),
    estado.podeDesfazer && botao('desfazer', 'desfazer', 'Desfazer', () => pedir({ tipo: 'desfazer' })),
    itens.length > 0 && botao('quebrar', 'quebrar', quebrar ? 'Não quebrar linhas' : 'Quebrar linhas', () => { quebrar = !quebrar; desenhar() }, '', true),
  ])
  avisos()
  parte('lista', [atual, itens.map(x => [x.id, x.nome, x.status, x.adicionadas, x.removidas, x.conflito])], () => itens.map(x => {
    const s = criar('small'), b = criar('button', '', x.nome)
    b.dataset.b = 'arquivo-' + x.id
    if (x === it) b.setAttribute('aria-current', 'true')
    s.append(criar('span', x.status === 'novo' ? 'v' : x.status === 'apagado' ? 'r' : 'a', x.status), ' ', criar('span', 'v', '+' + x.adicionadas), ' ', criar('span', 'r', '-' + x.removidas))
    if (x.conflito) s.append(' ', criar('span', 'a', '⚠ conflito'))
    b.append(s)
    b.onclick = () => ir(x.id)
    return b
  }))
  el('lista').hidden = itens.length === 0
  const andar = p => ir(itens[(posicao + p + itens.length) % itens.length].id)
  parte('cabeca', it ? [it.id, it.nome, it.status, it.conflito, it.emAndamento, it.notas, itens.map(x => x.id)] : 'nada', () => !it ? [criar('p', 'f', 'O que o Claude alterar aparece aqui para você aceitar ou recusar.')] : [
    itens.length > 1 && caixaCom('div', 'linha', botao('anterior', 'anterior', 'Arquivo anterior', () => andar(-1), '', true),
      criar('span', 'f', 'Arquivo ' + (posicao + 1) + ' de ' + itens.length), botao('proxima', 'proxima', 'Próximo arquivo', () => andar(1), '', true)),
    criar('h2', '', it.nome),
    it.emAndamento ? criar('p', 'f', 'O Claude está editando…') : caixaCom('div', 'linha',
      botao('aceitar', 'aceitar', 'Aceitar arquivo', () => pedir({ tipo: 'aceitar', ids: [it.id] }), 'verde'),
      !it.conflito && botao('recusar', 'recusar', 'Recusar arquivo', () => pedir({ tipo: 'recusar', ids: [it.id] }), 'vermelho'),
      botao('comentar', 'comentar', 'Comentar', () => escrever('comentar'), '', true),
      botao('perguntar', 'perguntar', 'Perguntar à IA', () => escrever('perguntar'), '', true),
      it.status !== 'apagado' && botao('ide', 'ide', vs ? 'Abrir o arquivo' : 'Ver na IDE', () => {
        const ls = item().linhas, l = (escolha ? ls.slice(escolha.de) : ls.filter(x => x.t === '+')).find(x => x.d !== undefined)
        if (vs) vs.postMessage({ abrir: it.nome, linha: l ? l.d : 1 })
        else pedir({ tipo: 'ide', id: it.id, linha: l ? l.d : 1 })
      }, '', !!vs)),
    it.conflito && !it.emAndamento && caixaCom('div', 'caixa ambar', criar('p', 'a', '⚠ Conflito: você editou este arquivo depois do Claude, e o diff inclui as suas mudanças. O que você quer fazer?'),
      caixaCom('div', 'linha', botao('manter', 'aceitar', 'Manter como está', () => pedir({ tipo: 'aceitar', ids: [it.id] }), 'verde'),
        botao('restaurar', 'recusar', 'Restaurar o original', () => confirmar('Restaurar o original descarta as mudanças do Claude e também as suas neste arquivo. Dá para desfazer logo depois.', 'Sim, restaurar o original', () => pedir({ tipo: 'recusar', ids: [it.id], forcar: true })), 'vermelho'))),
    ...it.notas.map(n => criar('p', 'f', n)),
  ])
  analise()
  conversa()
  diff()
  colocarCampo()
  travar()
}

function avisos() {
  if (!estado) return
  const m = estado.mensagem
  parte('avisos', [ligado, erro, m, estado.avisos, estado.ativo], () => [
    !ligado && criar('p', 'a', vs ? 'Sem ligação com o Claude: o chat está fechado ou o AO VIVO foi desativado nele. Abra o chat para continuar decidindo.'
      : 'A ligação com o Claude acabou. Clique em AMPLIAR no painel do chat para abrir uma janela nova.'),
    erro && criar('p', 'r', erro),
    m && caixaCom('div', 'aviso', criar('span', m.ok ? 'v' : 'r', m.texto), botao('fechar-mensagem', 'fechar', 'Fechar', () => pedir({ tipo: 'fechar-mensagem' }))),
    ...estado.avisos.map(a => criar('p', 'a', '⚠ ' + a)),
    !estado.ativo && criar('p', 'a', 'O revisor está desativado neste chat: mudanças novas do Claude não aparecem aqui.'),
  ])
}

function confirmar(texto, rotulo, fazer) {
  const d = el('pergunta')
  el('pergunta-texto').textContent = texto
  const nao = botao('cancelar', 'fechar', 'Cancelar', () => d.close(), '', true)
  el('pergunta-botoes').replaceChildren(nao, botao('confirmar', 'recusar', rotulo, () => { d.close(); fazer() }, 'vermelho', true))
  d.showModal()
  nao.focus()
}

const COR_GRAVIDADE = { 'crítica': 'r', alta: 'r', 'média': 'a', baixa: 's' }
function analise() {
  const a = estado.analise
  el('analise').hidden = !a
  const valem = a && a.estado === 'pronta' ? a.problemas.filter(p => dados.itens.some(i => i.id === p.item)) : []
  parte('analise', [a && { ...a, pagina: 0 }, valem.map(p => [p.id, dados.itens.find(i => i.id === p.item).versao])], () => {
    if (!a) return []
    const fechar = rotulo => botao('fechar-analise', 'fechar', rotulo, () => pedir({ tipo: 'fechar-analise' }))
    if (a.estado === 'fazendo') return [caixaCom('div', 'caixa', criar('h2', '', 'Analisando ' + plural(a.arquivos, 'arquivo', 'arquivos') + '…'),
      criar('p', 'f', 'Pode levar alguns minutos e usa o seu plano. A IA não altera nada, e você pode continuar revisando.'), caixaCom('div', 'linha', fechar('Cancelar análise')))]
    if (a.estado === 'erro') return [caixaCom('div', 'caixa', criar('p', 'r', a.erro), caixaCom('div', 'linha', fechar('Fechar análise')))]
    return [caixaCom('div', 'caixa',
      criar('h2', '', valem.length ? 'Análise: ' + plural(valem.length, 'problema', 'problemas')
        : a.problemas.length ? 'Análise: nenhum problema restante nos arquivos pendentes' : 'Análise: nenhum problema encontrado em ' + plural(a.arquivos, 'arquivo', 'arquivos')),
      a.fora.length > 0 && criar('p', 'a', 'Fora da análise (binário, sem diff ou grande demais): ' + a.fora.slice(0, 5).join(', ') + (a.fora.length > 5 ? ' e mais ' + (a.fora.length - 5) : '')),
      ...valem.map(p => caixaCom('div', 'caixa',
        caixaCom('div', 'linha', criar('strong', COR_GRAVIDADE[p.gravidade], p.gravidade.toLocaleUpperCase('pt-BR')), criar('span', 'f', p.tipo), criar('strong', '', p.nome + (p.linha ? ' · linha ' + p.linha : ''))),
        criar('p', 'texto', p.problema), p.sugestao && criar('p', 'texto', 'Sugestão: ' + p.sugestao),
        dados.itens.find(i => i.id === p.item).versao !== p.versao && criar('p', 'a', 'As mudanças deste arquivo são outras desde a análise; a linha pode não ser mais esta.'),
        caixaCom('div', 'linha', botao('ver-problema-' + p.id, 'ver', 'Ver no diff', () => verProblema(p), '', true),
          botao('levar-problema-' + p.id, 'comentar', 'Levar para o chat', () => pedir({ tipo: 'levar-problemas', problemas: [p.id] })),
          botao('dispensar-problema-' + p.id, 'fechar', 'Dispensar', () => pedir({ tipo: 'dispensar-problema', problema: p.id }))))),
      caixaCom('div', 'linha', valem.length > 1 && botao('levar-problemas', 'comentar', 'Levar todos para o chat', () => pedir({ tipo: 'levar-problemas', problemas: valem.map(p => p.id) })), fechar('Fechar análise')))]
  })
}

function verProblema(p) {
  trocar(p.item)
  const it = item(), campo = it.status === 'apagado' ? 'a' : 'd'
  const i = p.linha === undefined ? -1 : it.linhas.findIndex(l => l[campo] === p.linha)
  escolha = i >= 0 ? { de: i, ate: i } : undefined
  compor = undefined
  desenhar()
  if (i >= 0) linhaNaTela(i).scrollIntoView({ block: 'center' })
  else { el('corpo').scrollTop = el('codigo').offsetTop; if (p.linha !== undefined) { erro = 'A linha ' + p.linha + ' não aparece no diff atual de ' + it.nome + '.'; avisos() } }
}

/** Markdown bem simples: blocos de código, código no meio do texto e negrito. */
function formatado(texto) {
  const saida = criar('div', 'texto')
  texto.split(/^(\x60{3,}[^\n]*\n[^]*?^\x60{3,}[^\S\n]*$)/m).forEach((pedaco, i) => {
    if (i % 2) return saida.append(criar('pre', '', pedaco.replace(/^[^\n]*\n/, '').replace(/\n?\x60+[^\S\n]*$/, '')))
    pedaco.trim().split(/(\x60[^\x60\n]+\x60|\*\*[^*\n]+\*\*)/).forEach((t, j) => saida.append(!(j % 2) ? t : t[0] === '*' ? criar('strong', '', t.slice(2, -2)) : criar('code', '', t.slice(1, -1))))
  })
  return saida
}

const caixas = new Map()
/** Cada conversa mantém a sua caixa, para não perder a pergunta que está sendo digitada. */
function conversa() {
  const daqui = estado.respostas.filter(r => r.item === atual)
  for (const id of caixas.keys()) if (!estado.respostas.some(r => r.id === id)) caixas.delete(id)
  for (const r of daqui) {
    let c = caixas.get(r.id)
    if (!c) {
      c = { caixa: criar('div', 'caixa'), turnos: criar('div', 'caixa'), campo: criar('textarea'), botoes: criar('div', 'linha') }
      c.turnos.style.cssText = 'border:0;padding:0'
      c.campo.placeholder = 'Continue perguntando sobre isto…'
      c.campo.setAttribute('aria-label', c.campo.placeholder)
      const mandar = async () => { const t = c.campo.value; if (t.trim() && await pedir({ tipo: 'continuar', resposta: r.id, texto: t })) c.campo.value = '' }
      atalho(c.campo, mandar)
      c.botoes.append(botao('continuar-' + r.id, 'enviar', 'Perguntar', mandar, 'azul'),
        botao('levar-' + r.id, 'comentar', 'Levar para o chat', () => pedir({ tipo: 'levar-resposta', resposta: r.id })),
        botao('fechar-' + r.id, 'fechar', 'Fechar', () => pedir({ tipo: 'fechar-resposta', resposta: r.id })))
      c.caixa.append(criar('span', 'f', r.onde), c.turnos, c.campo, c.botoes)
      caixas.set(r.id, c)
    }
    const chave = JSON.stringify(r.turnos)
    if (c.chave === chave) continue
    c.chave = chave
    c.turnos.replaceChildren(...r.turnos.flatMap(t => [criar('strong', 'texto', t.pergunta),
      t.erro !== undefined ? criar('p', 'r', t.erro) : t.texto === undefined ? criar('p', 'f', 'Pensando…') : formatado(t.texto)]))
    const u = r.turnos[r.turnos.length - 1], pensando = u.texto === undefined && u.erro === undefined
    c.campo.hidden = c.botoes.children[0].hidden = pensando
    c.botoes.children[1].hidden = !r.turnos.some(t => t.texto !== undefined)
  }
  parte('conversa', daqui.map(r => r.id), () => daqui.map(r => caixas.get(r.id).caixa))
}

function atalho(campo, mandar) {
  campo.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void mandar() } })
}

const campo = caixaCom('div', 'preso')
campo.id = 'campo'
let campoFeito
function escrever(tipo) { compor = tipo; desenhar(); const t = campo.querySelector('textarea'); if (t) { t.focus(); campo.scrollIntoView({ block: 'nearest' }) } }

function faixa() {
  if (!escolha) return 'arquivo inteiro'
  const ls = item().linhas.slice(escolha.de, escolha.ate + 1).filter(l => l.t !== '@')
  const ns = ls.some(l => l.d !== undefined) ? ls.flatMap(l => l.d === undefined ? [] : [l.d]) : ls.flatMap(l => l.a === undefined ? [] : [l.a])
  const f = !ns.length ? 'trecho' : ns[0] === ns[ns.length - 1] ? 'linha ' + ns[0] : 'linhas ' + ns[0] + '–' + ns[ns.length - 1]
  return ls.some(l => l.d !== undefined) ? f : f + ' do original'
}

function colocarCampo() {
  const it = item()
  if (!it || (!compor && !escolha)) { campo.remove(); campoFeito = undefined; return }
  const chave = JSON.stringify([it.id, compor, escolha])
  if (campoFeito !== chave) {
    const antes = campo.querySelector('textarea')
    const area = compor && (antes || criar('textarea'))
    const pergunta = compor === 'perguntar'
    if (area) { area.placeholder = pergunta ? 'O que você quer saber sobre este código?' : 'O que o Claude deve mudar aqui?'; area.setAttribute('aria-label', area.placeholder) }
    const mandar = async () => {
      const alvo = item()
      if (!area.value.trim()) { area.focus(); return }
      if (await pedir({ tipo: compor, id: alvo.id, versao: alvo.versao, ...(escolha || {}), texto: area.value })) { area.value = ''; escolha = undefined; compor = undefined; desenhar() }
    }
    if (area) area.onkeydown = e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void mandar() } }
    campo.replaceChildren(caixaCom('div', 'caixa',
      caixaCom('div', 'linha', criar('strong', '', it.nome + ' · ' + faixa()),
        compor !== 'comentar' && botao('compor-comentario', 'comentar', 'Comentar', () => escrever('comentar'), '', true),
        compor !== 'perguntar' && botao('compor-pergunta', 'perguntar', 'Perguntar à IA', () => escrever('perguntar'), '', true),
        botao('compor-fechar', 'fechar', 'Cancelar', () => { escolha = undefined; compor = undefined; desenhar() }, '', true)),
      area, area && caixaCom('div', 'linha', botao('enviar', 'enviar', pergunta ? 'Perguntar' : 'Anexar ao chat', mandar, 'azul'),
        criar('span', 'f', pergunta ? 'A resposta aparece aqui e usa o seu plano. A IA não altera nada.' : 'O comentário entra no campo do chat; você decide quando enviar.'))))
    campoFeito = chave
  }
  const depois = escolha && linhaNaTela(escolha.ate)
  // Mover o campo tiraria o foco dele: só quando o lugar mudou.
  if (depois) { if (depois.nextSibling !== campo) depois.after(campo) } else if (el('corpo').children[1] !== campo) el('cabeca').after(campo)
}

const linhaNaTela = i => el('codigo').querySelector('[data-i="' + i + '"]')

function pintar(alvo, texto) {
  let fim = 0
  if (texto.length < 2000) for (const m of texto.matchAll(PEDACO)) {
    const classe = m[1] ? 'c' : m[2] ? 's' : m[3] ? 'd' : PALAVRAS.has(m[4]) ? 'k' : ''
    if (!classe) continue
    alvo.append(texto.slice(fim, m.index), criar('span', classe, m[0]))
    fim = m.index + m[0].length
  }
  alvo.append(texto.slice(fim))
}

function diff() {
  const it = item(), corpo = el('corpo'), topo = corpo.scrollTop, lado = corpo.scrollLeft
  const chave = JSON.stringify(it ? [it.id, it.versao, it.semDiff, it.linhas.length, it.blocos, it.emAndamento, it.conflito, quebrar] : 'nada')
  if (desenhado.codigo !== chave) {
    const mesmo = desenhado.codigo && it && desenhado.codigo.startsWith('["' + it.id)
    desenhado.codigo = chave
    const nos = []
    if (it && it.semDiff) nos.push(caixaCom('div', 'preso bloco', criar('p', 'a', it.semDiff)))
    else if (it) {
      nos.push(caixaCom('div', 'preso bloco', criar('p', 'f', 'Clique numa linha, ou arraste sobre várias, para comentar ou perguntar só sobre elas.' +
        (it.blocos ? ' Os botões no canto direito de cada um dos ' + it.blocos + ' blocos aceitam ou recusam só ele.' : ''))))
      const d = criar('div', quebrar ? 'quebrar' : '')
      d.id = 'diff'
      const largura = Math.max(3, ...it.linhas.reduce((s, l) => s.add(String(Math.max(l.a || 0, l.d || 0)).length), new Set()))
      const num = n => (n === undefined ? '' : String(n)).padStart(largura)
      it.linhas.forEach((l, i) => {
        if (l.t === '@') { const s = criar('div', 'salto', '⋯'); s.dataset.i = i; return d.append(s) }
        const linha = criar('div', 'l' + (l.t === '+' ? ' mais' : l.t === '-' ? ' menos' : '')), x = criar('span', 'x')
        linha.dataset.i = i
        pintar(x, l.x)
        linha.append(criar('span', 'n', num(l.a) + ' ' + num(l.d) + ' ' + l.t), x)
        if (l.b !== undefined && !it.emAndamento && (i === 0 || it.linhas[i - 1].b !== l.b)) linha.append(caixaCom('span', 'decide', decidir(it, l.b, 'aceitar'), decidir(it, l.b, 'recusar')))
        d.append(linha)
      })
      nos.push(d)
    }
    campo.remove()
    el('codigo').replaceChildren(...nos)
    if (mesmo) corpo.scrollTo(lado, topo)
  }
  for (const l of document.querySelectorAll('.escolhida')) l.classList.remove('escolhida')
  if (escolha) for (let i = escolha.de; i <= escolha.ate; i++) linhaNaTela(i).classList.add('escolhida')
}

function decidir(it, n, tipo) {
  const b = criar('button', 'i ' + (tipo === 'aceitar' ? 'verde' : 'vermelho'))
  b.type = 'button'
  b.dataset.pede = ''
  b.dataset.b = tipo + '-bloco-' + n
  b.title = tipo === 'aceitar' ? 'Aceitar este bloco' : 'Recusar este bloco'
  b.setAttribute('aria-label', b.title)
  b.append(icone(tipo))
  const fazer = forcar => pedir({ tipo: 'bloco', decisao: tipo, id: it.id, bloco: n, versao: it.versao, forcar })
  b.onclick = () => tipo === 'recusar' && it.conflito
    ? confirmar('Você editou este arquivo depois do Claude, e este bloco pode ter mudanças suas. Recusar mesmo assim?', 'Sim, recusar o bloco', () => fazer(true)) : fazer(false)
  return b
}

// ---------- escolher linhas

let inicio
const linhaDe = alvo => { const l = alvo.closest && alvo.closest('#diff > [data-i]'); return l && !alvo.closest('button') ? Number(l.dataset.i) : undefined }
el('codigo').addEventListener('mousedown', e => { inicio = e.button === 0 ? linhaDe(e.target) : undefined; if (e.shiftKey && inicio !== undefined) e.preventDefault() })
document.addEventListener('mouseup', e => {
  const de = inicio, ate = e.target instanceof Element ? linhaDe(e.target) : undefined
  inicio = undefined
  if (de === undefined || ate === undefined) return
  // Marcar um pedaço de uma linha é copiar texto, não escolher a linha.
  if (de === ate && String(getSelection())) return
  if (e.shiftKey && escolha) escolha = { de: Math.min(escolha.de, ate), ate: Math.max(escolha.ate, ate) }
  else if (de === ate && escolha && escolha.de === de && escolha.ate === de && !compor) escolha = undefined
  else escolha = { de: Math.min(de, ate), ate: Math.max(de, ate) }
  desenhar()
})

new ResizeObserver(() => el('corpo').style.setProperty('--larg', el('corpo').clientWidth + 'px')).observe(el('corpo'))
setInterval(() => { if (esperando && Date.now() > esperando.limite) naoFoi('O Claude não respondeu a tempo. Confira o diff antes de tentar de novo.') }, 1000)

// ---------- ligação

if (vs) {
  addEventListener('message', e => {
    const m = e.data
    if (m.estado) receber(m.estado, m.dados)
    if (m.vivo !== undefined) conexao(m.vivo)
    if (m.falhou) naoFoi(m.falhou)
  })
  vs.postMessage({ pronta: true })
} else {
  let ultimo, falhas = 0
  const volta = async () => {
    try {
      const texto = await (await fetch('estado.json')).text()
      const novo = JSON.parse(texto)
      falhas = 0
      conexao(true)
      if (texto !== ultimo) {
        let d
        if (!dados || dados.versao !== novo.versao) {
          d = await (await fetch('dados.json')).json()
          // Já saiu uma versão mais nova: a próxima volta pega as duas juntas.
          if (d.versao !== novo.versao) throw 0
        }
        ultimo = texto
        receber(novo, d)
      }
    } catch { if (++falhas === 4) conexao(false) }
    setTimeout(volta, Date.now() < rapido || falhas ? 200 : 800)
  }
  void volta()
}
`
