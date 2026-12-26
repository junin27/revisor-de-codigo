// Roda dentro do VS Code de teste e anota o que apareceu nas abas.
const vscode = require('vscode')
const fs = require('node:fs')
exports.run = () => new Promise(ok => {
  const nota = o => fs.appendFileSync(process.env.AO_VIVO_LOG, JSON.stringify({ t: Date.now(), ...o }) + '\n')
  const ao = d => d.uri.scheme === 'claude-ao-vivo'
  vscode.workspace.onDidOpenTextDocument(d => { if (ao(d)) nota({ abriu: d.uri.path, lingua: d.languageId, letras: d.getText().length }) })
  vscode.workspace.onDidChangeTextDocument(e => { if (ao(e.document)) nota({ letras: e.document.getText().length, texto: e.document.getText().slice(-40), visivel: vscode.window.visibleTextEditors.find(x => x.document === e.document)?.visibleRanges.at(-1)?.end.line, linhas: e.document.lineCount }) })
  vscode.window.onDidChangeVisibleTextEditors(es => nota({ editores: es.map(e => `${e.document.uri.scheme}:${e.document.uri.path.split('/').pop()}`) }))
  nota({ confiavel: vscode.workspace.isTrusted })
  const t = setInterval(() => { if (fs.existsSync(process.env.AO_VIVO_LOG + '.fim')) { clearInterval(t); nota({ abas: vscode.window.tabGroups.all.flatMap(g => g.tabs.map(x => x.label)) }); ok() } }, 200)
})
