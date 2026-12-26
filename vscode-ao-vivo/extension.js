const vscode = require('vscode')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { quadros } = require('./animacao')
const { criarRevisao } = require('./revisao')

const ESQUEMA = 'claude-ao-vivo'
const PASSO = 40
const DADOS = process.env.REVISOR_DADOS || path.join(os.homedir(), '.revisor-de-codigo')
const dorme = ms => new Promise(r => setTimeout(r, ms))
/** Qual IDE é esta: "code", "cursor", "windsurf"… Do mesmo arquivo em que o mod a encontrou. */
const EU = (() => { try { return JSON.parse(fs.readFileSync(path.join(vscode.env.appRoot, 'product.json'), 'utf8')).applicationName } catch { return undefined } })()
const chave = p => path.normalize(p).replace(/[\\/]+$/, '').toLowerCase()

function activate(contexto) {
  let vivo = true
  let texto = ''
  let numero = 0
  let pular = false
  let ultimoToque = 0
  let pastas = []
  const fila = []
  const mudou = new vscode.EventEmitter()
  const novas = vscode.window.createTextEditorDecorationType({ isWholeLine: true, backgroundColor: new vscode.ThemeColor('diffEditor.insertedLineBackground') })
  const cursor = vscode.window.createTextEditorDecorationType({
    after: { contentText: '▌', color: new vscode.ThemeColor('editorCursor.foreground') },
  })
  const barra = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 1000)
  barra.command = 'claudeAoVivo.pular'
  barra.tooltip = 'Clique para pular a animação'

  const abasAoVivo = () => vscode.window.tabGroups.all.flatMap(g => g.tabs)
    .filter(t => t.input instanceof vscode.TabInputText && t.input.uri.scheme === ESQUEMA)
  const fecharAbas = async () => { const abas = abasAoVivo(); if (abas.length) await vscode.window.tabGroups.close(abas, true) }

  /** As pastas de dados dos projetos abertos nesta janela. */
  function procurarPastas() {
    // Várias IDEs podem ter esta extensão e o mesmo projeto aberto: só a escolhida no painel mostra.
    let escolhida
    try { escolhida = JSON.parse(fs.readFileSync(path.join(DADOS, 'ides.json'), 'utf8')).escolhida?.id } catch { /* ninguém escolheu ainda */ }
    if (escolhida !== EU) { pastas = []; return }
    const abertas = (vscode.workspace.workspaceFolders ?? []).filter(f => f.uri.scheme === 'file').map(f => chave(f.uri.fsPath))
    let nomes = []
    try { nomes = fs.readdirSync(DADOS) } catch { /* o mod ainda não rodou */ }
    pastas = nomes.map(n => path.join(DADOS, n, 'ide')).filter(p => {
      try {
        const raiz = chave(JSON.parse(fs.readFileSync(path.join(p, 'projeto.json'), 'utf8')).raiz)
        return abertas.some(a => raiz === a || raiz.startsWith(a + path.sep))
      } catch { return false }
    })
    for (const p of pastas) {
      try { fs.writeFileSync(path.join(p, 'sinal.json'), JSON.stringify({ ide: EU, quando: Date.now() })) } catch { /* tenta de novo já */ }
    }
  }

  function buscarMudancas() {
    for (const p of pastas) {
      let nomes = []
      try { nomes = fs.readdirSync(p).filter(n => /^\d+-\d+\.json$/.test(n)).sort() } catch { continue }
      for (const n of nomes) {
        const arquivo = path.join(p, n)
        let dado
        try { dado = JSON.parse(fs.readFileSync(arquivo, 'utf8')) } catch { continue } // ainda sendo gravado
        // Quem consegue apagar é quem anima: outra janela não repete.
        try { fs.unlinkSync(arquivo) } catch { continue }
        if (typeof dado.caminho === 'string' && typeof dado.antes === 'string' && Array.isArray(dado.trocas)) fila.push(dado)
      }
    }
    if (fila.length && !animando) void animarFila()
  }

  let animando = false
  async function animarFila() {
    animando = true
    // Quem está digitando ou lendo código não perde o lugar: a animação abre ao lado.
    const ocupado = vscode.window.state.focused && vscode.window.activeTextEditor && Date.now() - ultimoToque < 15000
    revisao.procurar()
    const livre = revisao.colunaDoCodigo()
    const coluna = !livre ? (ocupado ? vscode.ViewColumn.Beside : vscode.ViewColumn.Active)
      // Com a revisão aberta, quem está editando ganha uma terceira coluna em vez de perder uma das duas.
      : ocupado ? vscode.ViewColumn.Three : livre
    let ondeFicou = coluna
    try {
      while (vivo && fila.length) ondeFicou = (await animar(fila.shift(), ondeFicou)) ?? ondeFicou
    } finally {
      animando = false
      barra.hide()
    }
  }

  async function animar(m, coluna) {
    const nome = path.basename(m.caminho)
    pular = false
    texto = m.antes
    const uri = vscode.Uri.from({ scheme: ESQUEMA, path: `/${++numero}/AO VIVO · ${nome}` })
    barra.text = `$(broadcast) Claude ao vivo: ${nome}`
    barra.show()
    let primeira = 0
    try {
      const doc = await vscode.workspace.openTextDocument(uri)
      const editor = await vscode.window.showTextDocument(doc, { viewColumn: coluna, preserveFocus: true, preview: false })
      coluna = editor.viewColumn ?? coluna
      primeira = m.trocas[0]?.linha ?? 0
      editor.revealRange(new vscode.Range(primeira, 0, primeira, 0), vscode.TextEditorRevealType.InCenter)
      let duracao = PASSO
      for (const q of quadros(m.antes, m.trocas, () => duracao, () => fila.length)) {
        if (!vivo || pular || doc.isClosed) break
        const inicio = Date.now()
        texto = q.texto
        mudou.fire(uri)
        await chegar(doc, q.texto)
        const e = vscode.window.visibleTextEditors.find(x => x.document === doc)
        if (e) {
          const fimDaLinha = doc.lineAt(Math.min(q.cursor, doc.lineCount - 1)).range.end
          // Num arquivo novo tudo é novo: pintar tudo só atrapalharia a leitura.
          if (m.antes) e.setDecorations(novas, q.novas.map(([a, b]) => new vscode.Range(a, 0, b, 0)))
          e.setDecorations(cursor, [new vscode.Range(fimDaLinha, fimDaLinha)])
          e.revealRange(new vscode.Range(q.cursor, 0, Math.min(q.cursor + 3, doc.lineCount - 1), 0), vscode.TextEditorRevealType.InCenterIfOutsideViewport)
        }
        await dorme(Math.max(0, PASSO - (Date.now() - inicio)))
        duracao = Math.min(500, Date.now() - inicio)
      }
      if (!pular && vivo) await dorme(fila.length ? 150 : 900)
      // Aba fechada pela pessoa: ela não quer ver, então não abrir nada no lugar.
      if (doc.isClosed) return coluna
    } catch (erro) {
      console.error('Claude ao vivo:', erro)
    }
    if (!vivo) return coluna
    if (m.apagado) vscode.window.setStatusBarMessage(`Claude apagou ${nome}`, 5000)
    else if (!fila.some(f => chave(f.caminho) === chave(m.caminho)) && fs.existsSync(m.caminho)) {
      const r = new vscode.Range(primeira, 0, primeira, 0)
      await vscode.window.showTextDocument(vscode.Uri.file(m.caminho), { viewColumn: coluna, preserveFocus: true, preview: true, selection: r }).then(undefined, () => undefined)
    }
    await fecharAbas()
    return coluna
  }

  /** Espera o editor mostrar o quadro; sem isso, os quadros se atropelam. */
  function chegar(doc, esperado) {
    const igual = () => doc.isClosed || doc.getText().replace(/\r\n/g, '\n') === esperado
    if (igual()) return Promise.resolve()
    return new Promise(ok => {
      const fim = () => { ouvinte.dispose(); clearTimeout(limite); ok() }
      const limite = setTimeout(fim, 1000)
      const ouvinte = vscode.workspace.onDidChangeTextDocument(e => { if (e.document === doc && igual()) fim() })
    })
  }

  const revisao = criarRevisao(() => pastas)
  procurarPastas()
  revisao.procurar()
  const t1 = setInterval(procurarPastas, 3000)
  const t2 = setInterval(buscarMudancas, 200)
  contexto.subscriptions.push(
    vscode.workspace.registerTextDocumentContentProvider(ESQUEMA, { onDidChange: mudou.event, provideTextDocumentContent: () => texto }),
    vscode.commands.registerCommand('claudeAoVivo.pular', () => { pular = true }),
    vscode.window.onDidChangeTextEditorSelection(e => {
      if (e.kind === vscode.TextEditorSelectionChangeKind.Keyboard || e.kind === vscode.TextEditorSelectionChangeKind.Mouse) ultimoToque = Date.now()
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(procurarPastas),
    mudou, novas, cursor, barra, ...revisao.descartaveis,
    { dispose() { vivo = false; clearInterval(t1); clearInterval(t2) } },
  )
  // Sobras de uma janela fechada no meio da animação.
  void fecharAbas()
}

module.exports = { activate, deactivate() {} }
