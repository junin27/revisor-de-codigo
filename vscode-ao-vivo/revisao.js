// A revisão do mod dentro do VS Code. A página é a mesma da janela ampliada e vem da
// pasta de dados do chat; daqui só saem pedidos, que o mod confere e cumpre.
const vscode = require('vscode')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

const ler = arquivo => { try { return fs.readFileSync(arquivo, 'utf8') } catch { return undefined } }

/** `pastas()` devolve as pastas "ao-vivo" dos projetos abertos nesta janela. */
function criarRevisao(pastas) {
  let painel
  let tela // { pasta, raiz, abrir }
  let pronta = false
  let ultimoEstado, ultimosDados, ultimoVivo
  let ordem = 0
  let jaVi = Date.now() - 120000
  const enviados = []
  const barra = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 999)
  barra.command = 'claudeAoVivo.revisao'
  barra.text = '$(checklist) Revisão do Claude'
  barra.tooltip = 'Abrir a revisão das mudanças do Claude'

  /** A tela do último chat que ligou o AO VIVO num dos projetos abertos. */
  function procurar() {
    let melhor
    for (const p of pastas()) {
      try {
        const { chat, abrir } = JSON.parse(fs.readFileSync(path.join(p, 'tela.json'), 'utf8'))
        if (!/^[\w-]+$/.test(chat) || typeof abrir !== 'number' || (melhor && melhor.abrir >= abrir)) continue
        const { raiz } = JSON.parse(fs.readFileSync(path.join(p, 'projeto.json'), 'utf8'))
        melhor = { pasta: path.join(p, '..', 'telas', chat), raiz, abrir }
      } catch { /* este projeto ainda não tem revisão */ }
    }
    if (!melhor) return
    const outra = melhor.pasta !== tela?.pasta
    tela = melhor
    barra.show()
    if (outra && painel) montar()
    if (melhor.abrir > jaVi && ler(path.join(melhor.pasta, 'index.html'))) { jaVi = melhor.abrir; void abrir(true) }
  }

  let abrindo = false
  async function abrir(semFoco) {
    if (!tela) return vscode.window.showInformationMessage('Nenhuma revisão do Claude neste projeto. Ative "Ver ao vivo no VS Code" no painel do revisor.')
    if (painel) return painel.reveal(undefined, semFoco)
    if (abrindo) return
    abrindo = true
    try {
      // Sem nada aberto, a revisão ocuparia o lugar do código: abre a coluna da direita antes.
      const grupos = vscode.window.tabGroups.all
      if (grupos.length === 1 && grupos[0].tabs.length === 0) await vscode.commands.executeCommand('vscode.setEditorLayout', { orientation: 0, groups: [{}, {}] })
    } finally { abrindo = false }
    painel = vscode.window.createWebviewPanel('claudeRevisao', 'Revisão do Claude', { viewColumn: vscode.ViewColumn.Two, preserveFocus: semFoco }, { retainContextWhenHidden: true })
    painel.onDidDispose(() => { painel = undefined; pronta = false })
    painel.webview.onDidReceiveMessage(receber)
    painel.onDidChangeViewState(() => atualizar())
    montar()
  }

  function montar() {
    const html = ler(path.join(tela.pasta, 'index.html'))
    if (!html) return
    pronta = false
    ultimoEstado = ultimosDados = ultimoVivo = undefined
    const w = painel.webview
    const pasta = vscode.Uri.file(tela.pasta)
    w.options = { enableScripts: true, localResourceRoots: [pasta] }
    const programa = w.asWebviewUri(vscode.Uri.joinPath(pasta, 'pagina.js'))
    const nonce = crypto.randomBytes(16).toString('hex')
    w.html = html
      .replace(/(http-equiv="Content-Security-Policy" content=")[^"]*/, (_, a) => `${a}default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'`)
      .replace('src="pagina.js"', () => `nonce="${nonce}" src="${programa}?${nonce}"`)
  }

  function atualizar() {
    if (!painel?.visible || !pronta || !tela) return
    let quando = 0
    try { quando = fs.statSync(path.join(tela.pasta, 'vivo.json')).mtimeMs } catch { /* chat fechado */ }
    const vivo = Date.now() - quando < 15000
    const texto = ler(path.join(tela.pasta, 'estado.json'))
    if (texto && texto !== ultimoEstado) {
      try {
        const estado = JSON.parse(texto)
        let dados
        if (estado.versao !== ultimosDados) {
          dados = JSON.parse(ler(path.join(tela.pasta, 'dados.json')))
          if (dados.versao !== estado.versao) return // já saiu uma versão mais nova: na próxima volta
        }
        ultimoEstado = texto
        ultimosDados = estado.versao
        void painel.webview.postMessage({ estado, dados })
      } catch { return } // no meio de uma gravação
    }
    if (vivo !== ultimoVivo) { ultimoVivo = vivo; void painel.webview.postMessage({ vivo }) }
    // Um pedido que ninguém pegou é retirado: cumprir depois, sem a pessoa ver, seria perigoso.
    while (enviados.length && Date.now() - enviados[0].quando > 10000) {
      const { arquivo } = enviados.shift()
      try { fs.unlinkSync(arquivo) } catch { continue } // o mod já pegou
      void painel.webview.postMessage({ falhou: 'O chat do Claude não respondeu, e nada foi alterado. Confira se ele está aberto.' })
    }
  }

  function receber(m) {
    if (m.pronta) { pronta = true; ultimoEstado = ultimosDados = ultimoVivo = undefined; return atualizar() }
    if (typeof m.abrir === 'string') return void abrirArquivo(m.abrir, m.linha)
    if (typeof m.acao !== 'string' || !tela) return
    try {
      const fila = path.join(tela.pasta, 'acoes')
      fs.mkdirSync(fila, { recursive: true })
      const nome = `${Date.now()}-${String(++ordem).padStart(6, '0')}`
      const arquivo = path.join(fila, `${nome}.json`)
      // Só aparece com o nome final depois de inteiro.
      fs.writeFileSync(path.join(fila, `${nome}.tmp`), m.acao)
      fs.renameSync(path.join(fila, `${nome}.tmp`), arquivo)
      enviados.push({ arquivo, quando: Date.now() })
    } catch (erro) {
      void painel?.webview.postMessage({ falhou: `Não foi possível falar com o Claude: ${erro.message}` })
    }
  }

  async function abrirArquivo(nome, linha) {
    const l = Math.max(0, (Number(linha) || 1) - 1)
    try {
      await vscode.window.showTextDocument(vscode.Uri.file(path.resolve(tela.raiz, nome)), { viewColumn: colunaDoCodigo(), selection: new vscode.Range(l, 0, l, 0) })
    } catch {
      void vscode.window.showWarningMessage(`Não foi possível abrir ${nome}.`)
    }
  }

  /** Onde mostrar código sem cobrir a revisão; undefined se ela está fechada. */
  const colunaDoCodigo = () => !painel ? undefined : painel.viewColumn === vscode.ViewColumn.One ? vscode.ViewColumn.Two : vscode.ViewColumn.One

  const t1 = setInterval(procurar, 1000)
  const t2 = setInterval(atualizar, 250)
  return {
    colunaDoCodigo, procurar,
    descartaveis: [barra, vscode.commands.registerCommand('claudeAoVivo.revisao', () => { procurar(); return abrir(false) }),
      { dispose() { clearInterval(t1); clearInterval(t2); painel?.dispose() } }],
  }
}

module.exports = { criarRevisao }
