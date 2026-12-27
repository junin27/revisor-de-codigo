// Com a extensão em várias IDEs, só a escolhida no painel recebe as mudanças.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import Module, { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'escolha-'))
const pasta = path.join(base, 'projeto-1', 'ide')
fs.mkdirSync(pasta, { recursive: true })
fs.writeFileSync(path.join(base, 'product.json'), JSON.stringify({ applicationName: 'cursor' }))
fs.writeFileSync(path.join(pasta, 'projeto.json'), JSON.stringify({ raiz: base }))
process.env.REVISOR_DADOS = base

// Tudo o que a extensão pede ao editor existe e não faz nada.
const nada = () => new Proxy(function () {}, { get: (_, k) => (k === 'then' ? undefined : k === Symbol.iterator ? [][k].bind([]) : k === 'length' ? 0 : nada()), apply: () => nada(), construct: () => nada() })
const vscode = new Proxy({
  env: { appRoot: base },
  workspace: new Proxy({ workspaceFolders: [{ uri: { scheme: 'file', fsPath: base } }] }, { get: (o, k) => o[k] ?? nada() }),
  window: new Proxy({ tabGroups: { all: [] } }, { get: (o, k) => o[k] ?? nada() }),
}, { get: (o, k) => o[k] ?? nada() })
const original = Module._load
Module._load = (nome, ...r) => (nome === 'vscode' ? vscode : original(nome, ...r))
const { activate } = createRequire(import.meta.url)('../extension.js')

const sinal = path.join(pasta, 'sinal.json')
const ligar = () => { const c = { subscriptions: [] }; activate(c); c.subscriptions.forEach(x => x.dispose()) }

test('só a IDE escolhida dá sinal', () => {
  ligar()
  assert.equal(fs.existsSync(sinal), false, 'sem escolha')
  fs.writeFileSync(path.join(base, 'ides.json'), JSON.stringify({ escolhida: { id: 'code' } }))
  ligar()
  assert.equal(fs.existsSync(sinal), false, 'outra escolhida')
  fs.writeFileSync(path.join(base, 'ides.json'), JSON.stringify({ escolhida: { id: 'cursor' } }))
  ligar()
  assert.equal(JSON.parse(fs.readFileSync(sinal, 'utf8')).ide, 'cursor')
  fs.rmSync(base, { recursive: true })
})
