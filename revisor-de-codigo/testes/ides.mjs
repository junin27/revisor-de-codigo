// A escolha da IDE: a procura de verdade no PowerShell e os cliques no painel.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { describe, test } from 'node:test'
import { AJUDANTE, DETECTAR } from '../hooks/ides.ts'
import { SCRIPT } from '../hooks/ide.ts'
import { projeto, sessao, VSCODE } from './motor.mjs'

process.env.REVISOR_SIMULAR = '1'
const BLOCO = 'C:\\Windows\\System32\\notepad.exe'
const ps = (script, env) => execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', env: { ...process.env, ...env } }).trim()
const caso = (nome, fn) => test(nome, async () => {
  const p = projeto({ 'a.txt': 'um\ndois\ntres\n' })
  try { await fn(p) } finally { await Promise.all(p.sessoes.map(s => s.fechar())); p.limpar() }
})
/** Uma IDE baseada no VS Code que ninguém conhece. */
function inventada(p, app = 'resources/app', versao = '1.99.0') {
  const pasta = path.join(p.base, 'Édito Novo')
  fs.mkdirSync(path.join(pasta, app), { recursive: true })
  fs.mkdirSync(path.join(pasta, 'bin'), { recursive: true })
  fs.copyFileSync(BLOCO, path.join(pasta, 'Edito.exe'))
  fs.writeFileSync(path.join(pasta, 'bin/edito.cmd'), '')
  fs.writeFileSync(path.join(pasta, app, 'product.json'), JSON.stringify({ nameShort: 'Edito', nameLong: 'Édito Novo', applicationName: 'edito', dataFolderName: '.edito' }))
  fs.writeFileSync(path.join(pasta, app, 'package.json'), JSON.stringify({ version: versao }))
  return path.join(pasta, 'Edito.exe')
}
const webstorm = { id: 'exe-webstorm', nome: 'WebStorm', exe: BLOCO, modo: 'arquivo', aberta: true, adicionada: false }
/** Pedidos ao ajudante de verdade, com o "programa escolhido" vindo de um arquivo. */
function ajudar(p, exe, ...pedidos) {
  const arquivo = path.join(p.base, 'escolhido')
  fs.writeFileSync(arquivo, exe)
  return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', AJUDANTE], { encoding: 'utf8', input: pedidos.join('\n') + '\n', env: { ...process.env, REVISOR_ESCOLHIDO: arquivo } }).trim().split(/\r?\n/).map(l => JSON.parse(l))
}
const guardado = p => JSON.parse(fs.readFileSync(path.join(p.dados, 'ides.json'), 'utf8'))
const ate = async (fn, oque) => { for (let i = 0; i < 200; i++) { if (await fn()) return; await new Promise(r => setTimeout(r, 100)) } throw new Error(`não aconteceu: ${oque}`) }

describe('IDEs', { concurrency: 3 }, () => {
  caso('procura completa: só devolve programas que existem, sem repetir', async () => {
    const lista = JSON.parse(ps(DETECTAR, { REVISOR_IDES: '' }))
    assert.ok(Array.isArray(lista))
    assert.equal(new Set(lista.map(i => i.id)).size, lista.length)
    for (const i of lista) {
      assert.ok(fs.existsSync(i.exe), i.exe)
      assert.equal(i.adicionada, false)
      if (i.modo === 'extensao') assert.ok(fs.existsSync(i.comando) && i.dados.startsWith('.'), i.id)
    }
  })

  caso('reconhece uma baseada no VS Code desconhecida, com acento, nos dois formatos de pasta', async p => {
    for (const app of ['resources/app', 'abc123/resources/app']) {
      const exe = inventada(p, app)
      const [{ escolheu }, { conferido, ide: i }] = ajudar(p, exe, 'ADICIONAR')
      assert.equal(escolheu, exe)
      assert.equal(conferido, 'OK')
      assert.deepEqual([i.id, i.nome, i.modo, i.dados, i.exe], ['edito', 'Édito Novo', 'extensao', '.edito', exe])
      fs.rmSync(path.dirname(exe), { recursive: true })
    }
  })

  caso('programa de terminal, que executaria o código, é recusado', async p => {
    for (const e of [process.execPath, 'C:\\Windows\\System32\\cmd.exe', 'C:\\Windows\\System32\\wscript.exe', 'C:\\Windows\\explorer.exe']) {
      const r = ajudar(p, e, 'ADICIONAR').at(-1)
      assert.equal(r.conferido, 'RECUSADO', e)
      assert.equal(r.ide?.id, undefined)
    }
    assert.equal(ajudar(p, 'C:\\Windows\\win.ini', 'ADICIONAR').at(-1).conferido, 'INVALIDO')
  })

  caso('cada IDE recebe a linha do jeito dela', async p => {
    const abrir = (nome, modo = 'arquivo', arquivo = 'D:\\x y\\a.js') => {
      const exe = path.join(p.base, nome); fs.writeFileSync(exe, '')
      return ps(SCRIPT, { REVISOR_EXE: exe, REVISOR_MODO: modo, REVISOR_RAIZ: 'D:\\x y', REVISOR_ARQUIVO: arquivo, REVISOR_LINHA: '7' })
    }
    assert.equal(abrir('Edito.exe', 'extensao'), 'Edito "D:\\x y" --goto "D:\\x y\\a.js:7"')
    assert.equal(abrir('pycharm64.exe'), 'pycharm64 "D:\\x y" --line 7 "D:\\x y\\a.js"')
    assert.equal(abrir('notepad++.exe'), 'notepad++ -n7 "D:\\x y\\a.js"')
    assert.equal(abrir('outro.exe'), 'outro "D:\\x y\\a.js"')
    assert.equal(abrir('outro.exe', 'arquivo', ''), 'NADA')
    assert.equal(abrir('pycharm64.exe', 'arquivo', ''), 'pycharm64 "D:\\x y"')
    assert.equal(ps(SCRIPT, { REVISOR_EXE: 'C:\\nao\\existe.exe', REVISOR_ARQUIVO: 'x' }), 'SUMIU')
  })

  caso('ligar mostra a lista; cancelar não liga; escolher liga e abre o arquivo na linha', async p => {
    p.ides = [VSCODE, webstorm]
    const s = await sessao(p); s.noDesktop()
    await s.editar('z.txt', 'z\n')
    await s.apertar('configurar'); await s.apertar('ao-vivo')
    const t = await s.texto()
    assert.match(t, /Em qual IDE/)
    assert.match(t, /WEBSTORM/)
    assert.match(t, /aberta agora/)
    await s.apertar('fechar-ides')
    assert.equal(await s.temBotao('ide-code'), false)
    assert.equal(fs.existsSync(path.join(p.dados, 'ides.json')), false)
    await s.apertar('ir-revisao')
    assert.match(await s.aoVivo('exe-webstorm'), /IDE: WebStorm/)
    assert.equal(guardado(p).escolhida.id, 'exe-webstorm')
    await s.editar('a.txt', 'um\ndois\nTRES\n')
    await ate(() => s.registro.ide.some(x => x.endsWith('a.txt"')), 'abrir a.txt')
    // Outra IDE usa o próprio sinal: trocar não aproveita o da anterior.
    await s.apertar('configurar'); await s.apertar('buscar-ides')
    assert.match(await s.texto(), /última usada/)
    await s.apertar('fechar-ides')
    assert.match(await s.texto(), /IDE: WebStorm/)
    await s.apertar('ao-vivo')
    assert.doesNotMatch(await s.texto(), /TROCAR IDE/)
  })

  caso('computador sem IDE: avisa e deixa adicionar', async p => {
    p.ides = []
    const s = await sessao(p); s.noDesktop()
    await s.apertar('ao-vivo').catch(async () => { await s.apertar('configurar'); await s.apertar('ao-vivo') })
    assert.match(await s.texto(), /Nenhuma IDE encontrada/)
    assert.equal(await s.temBotao('adicionar-ide'), true)
  })

  caso('adicionar a própria IDE, achar na lista de novo e tirar', async p => {
    p.idesReais = true
    const escolher = exe => fs.writeFileSync(path.join(p.base, 'escolhido'), exe)
    const s = await sessao(p); s.noDesktop()
    await s.editar('z.txt', 'z\n')
    await s.apertar('configurar'); await s.apertar('ao-vivo')
    const pronta = () => ate(() => s.temBotao('adicionar-ide'), 'lista pronta')
    await pronta()
    escolher('') // cancelou a janela
    await s.apertar('adicionar-ide'); await pronta()
    assert.equal(fs.existsSync(path.join(p.dados, 'ides.json')), false)
    escolher(process.execPath)
    await s.apertar('adicionar-ide'); await pronta()
    assert.match(await s.texto(), /não é um editor/)
    const exe = inventada(p)
    escolher(exe)
    const t = Date.now()
    await s.apertar('adicionar-ide'); await pronta()
    assert.ok(Date.now() - t < 6000, `reconhecer levou ${Date.now() - t} ms`)
    assert.match(await s.texto(), /Édito Novo entrou na lista/)
    assert.match(await s.texto(), /Adicionadas por você/)
    assert.deepEqual(guardado(p).adicionadas, [exe])
    await s.apertar('buscar-ides'); await pronta()
    assert.equal(await s.temBotao('ide-edito'), true, 'continua depois de procurar de novo')
    await s.apertar('tirar-edito')
    assert.deepEqual(guardado(p).adicionadas, [])
    assert.equal(await s.temBotao('ide-edito'), false)
    await s.apertar('fechar-ides')
    await ate(() => s.registro.filhos.every(f => f.exitCode !== null || f.signalCode), 'nenhum processo sobrando')
  })

  caso('quem já usava o ao vivo antes da escolha continua no VS Code', async p => {
    p.ides = [webstorm, VSCODE]
    const s = await sessao(p, { config: { ativo: true, aoVivo: true } })
    await s.editar('a.txt', 'x\n')
    assert.equal(guardado(p).escolhida.id, 'code')
  })
})
