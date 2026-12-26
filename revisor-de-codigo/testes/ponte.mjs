// A ligação das janelas com o mod: servidor de verdade no PowerShell e a fila do VS Code.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { describe, test } from 'node:test'
import { lerPedido } from '../hooks/ponte.ts'
import { projeto, sessao } from './motor.mjs'

process.env.REVISOR_SIMULAR = '1'
const dorme = ms => new Promise(r => setTimeout(r, ms))
const caso = (nome, arquivos, fn) => test(nome, async () => {
  const p = projeto(arquivos)
  try { const s = await sessao(p); s.noDesktop(); await fn(p, s) } finally { await Promise.all(p.sessoes.map(x => x.fechar())); await dorme(400); p.limpar() }
})
const daPasta = p => path.join(p.dados, fs.readdirSync(p.dados).find(n => n.startsWith('projeto-')))
const tela = (p, chat = 'chat') => path.join(daPasta(p), 'telas', chat)
const json = f => JSON.parse(fs.readFileSync(f, 'utf8'))
async function ate(fn, oque, ms = 6000) {
  for (const fim = Date.now() + ms; Date.now() < fim; await dorme(40)) { try { const v = await fn(); if (v) return v } catch { /* ainda não */ } }
  throw new Error(`não aconteceu: ${oque}`)
}
const pedir = (url, { metodo = 'GET', corpo, cab = {} } = {}) => new Promise((ok, erro) => {
  const r = http.request(url, { method: metodo, headers: cab, agent: false }, res => { let t = ''; res.setEncoding('utf8').on('data', d => { t += d }).on('end', () => ok({ codigo: res.statusCode, texto: t, cab: res.headers })) })
  r.on('error', erro); r.end(corpo)
})

describe('ponte com as janelas', { concurrency: 3 }, () => {
  caso('AMPLIAR: a janela recebe o diff, acompanha as mudanças e decide', { 'a.txt': 'v1\n' }, async (p, s) => {
    const mal = '</script><img src=x onerror=alert(1)>\u2028"fim ação'
    await s.editar('a.txt', `${mal}\n`)
    assert.equal(fs.existsSync(path.join(daPasta(p), 'telas')), false, 'nada é gravado antes de pedir a janela')
    await s.apertar('ampliar')
    const url = s.registro.env.REVISOR_PAGINA
    assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{32}\/$/)
    const ver = async n => JSON.parse((await pedir(url + n)).texto)
    const d = await ver('dados.json')
    assert.deepEqual(d.itens[0].linhas.filter(l => l.t !== ' ').map(l => l.t + l.x), ['-v1', `+${mal}`])
    assert.equal((await ver('estado.json')).escolhido, d.itens[0].id)
    await s.editar('b.txt', 'novo\n')
    const d2 = await ver('dados.json')
    assert.deepEqual(d2.itens.map(i => i.nome), ['a.txt', 'b.txt'])
    const mandar = o => pedir(url + 'acao', { metodo: 'POST', corpo: JSON.stringify(o), cab: { Origin: new URL(url).origin } })
    assert.equal((await mandar({ n: 'x1', tipo: 'recusar', ids: [d2.itens[0].id] })).codigo, 204)
    await ate(async () => (await ver('estado.json')).feitas.includes('x1'), 'recusar')
    assert.equal(p.ler('a.txt').toString(), 'v1\n')
    await mandar({ n: 'x2', tipo: 'comentar', id: d2.itens[1].id, versao: d2.itens[1].versao, texto: 'ação “certa”' })
    await ate(() => s.registro.chat, 'comentário')
    assert.match(s.registro.chat, /`b\.txt` \(arquivo inteiro\):\nação “certa”/)
    await mandar({ n: 'x3', tipo: 'desfazer' })
    await ate(() => p.ler('a.txt').toString() === `${mal}\n`, 'desfazer')
    // Dois pedidos colados: o segundo espera o primeiro em vez de se perder.
    await Promise.all([mandar({ n: 'x4', tipo: 'recusar', ids: [d2.itens[0].id] }), dorme(30).then(() => mandar({ n: 'x5', tipo: 'desfazer' }))])
    await ate(async () => (await ver('estado.json')).feitas.includes('x5'), 'desfazer colado')
    assert.equal(p.ler('a.txt').toString(), `${mal}\n`)
  })

  caso('servidor recusa quem não tem o código, vem de outro site ou pede outro arquivo', { 'a.txt': 'v1\n' }, async (p, s) => {
    await s.editar('a.txt', 'v2\n')
    await s.apertar('ampliar')
    const url = s.registro.env.REVISOR_PAGINA, { origin, host } = new URL(url)
    const id = json(path.join(tela(p), 'dados.json')).itens[0].id
    const corpo = JSON.stringify({ n: 'm', tipo: 'recusar', ids: [id] })
    const codigo = async (u, o) => (await pedir(u, o)).codigo
    assert.equal(await codigo(url), 200)
    assert.equal(await codigo(`${origin}/`), 403)
    assert.equal(await codigo(`${origin}/${'0'.repeat(32)}/dados.json`), 403)
    assert.equal(await codigo(url, { cab: { Host: 'site-do-mal.com' } }), 403)
    assert.equal(await codigo(url + 'acao', { metodo: 'POST', corpo }), 403)
    assert.equal(await codigo(url + 'acao', { metodo: 'POST', corpo, cab: { Origin: 'https://site-do-mal.com' } }), 403)
    for (const n of ['../estado.json', '..%2f..%2festado.json', 'vivo.json', 'C:/Windows/win.ini']) assert.equal(await codigo(url + n).catch(() => 404) === 200, false, n)
    assert.equal(await codigo(url + 'acao', { metodo: 'POST', corpo: 'x'.repeat(600000), cab: { Origin: origin } }).catch(() => 400), 400)
    // Só este computador alcança.
    const { execFileSync } = await import('node:child_process')
    const escuta = execFileSync('netstat', ['-ano', '-p', 'TCP'], { encoding: 'utf8' }).split('\n').filter(l => l.includes(`:${host.split(':')[1]} `) && /LISTEN|OUVINDO|ESCUTA/i.test(l))
    assert.ok(escuta.length === 1 && escuta[0].includes('127.0.0.1:'), escuta.join())
    assert.equal(p.ler('a.txt').toString(), 'v2\n')
  })

  caso('fila do VS Code: decide um bloco, não repete e descarta pedido velho', { 'a.txt': Array.from({ length: 20 }, (_, i) => `l${i}\n`).join('') }, async (p, s) => {
    const original = p.ler('a.txt').toString()
    const dois = original.replace('l2\n', 'DOIS\n').replace('l15\n', 'QUINZE\n')
    fs.mkdirSync(path.join(daPasta(p), 'ao-vivo'), { recursive: true })
    const sinal = () => fs.writeFileSync(path.join(daPasta(p), 'ao-vivo', 'vscode.json'), JSON.stringify({ quando: Date.now() }))
    sinal()
    await s.editar('a.txt', dois)
    await s.aoVivo()
    assert.equal(json(path.join(daPasta(p), 'ao-vivo', 'tela.json')).chat, 'chat')
    assert.ok(fs.existsSync(path.join(tela(p), 'index.html')) && fs.existsSync(path.join(tela(p), 'vivo.json')))
    const item = json(path.join(tela(p), 'dados.json')).itens[0]
    const fila = path.join(tela(p), 'acoes')
    fs.mkdirSync(fila, { recursive: true })
    const por = (nome, o) => { fs.writeFileSync(path.join(fila, nome), JSON.stringify(o)) }
    // Deixado há um minuto, com o chat fechado: não pode valer agora.
    por('1.tmp', { n: 'velho', tipo: 'recusar', ids: [item.id] })
    const antes = new Date(Date.now() - 60000)
    fs.utimesSync(path.join(fila, '1.tmp'), antes, antes)
    fs.renameSync(path.join(fila, '1.tmp'), path.join(fila, '1-000001.json'))
    await ate(() => fs.readdirSync(fila).length === 0, 'fila vazia')
    assert.equal(p.ler('a.txt').toString(), dois)
    const bloco = { n: 'b1', tipo: 'bloco', decisao: 'recusar', id: item.id, bloco: 1, versao: item.versao }
    por('2-000001.json', bloco); por('2-000002.json', bloco)
    await ate(() => json(path.join(tela(p), 'estado.json')).feitas.includes('b1'), 'bloco')
    await dorme(900)
    const um = p.ler('a.txt').toString()
    assert.ok(um === original.replace('l2\n', 'DOIS\n') || um === original.replace('l15\n', 'QUINZE\n'), um)
    // Linhas escolhidas num diff que já mudou.
    por('3-000001.json', { n: 'c1', tipo: 'comentar', id: item.id, versao: item.versao, de: 0, ate: 1, texto: 'x' })
    await ate(() => json(path.join(tela(p), 'estado.json')).feitas.includes('c1'), 'comentário')
    assert.match(json(path.join(tela(p), 'estado.json')).mensagem.texto, /acabou de mudar/)
    assert.equal(s.registro.chat, '')
  })

  caso('conflito: recusar pela janela não apaga a edição da pessoa sem forçar', { 'a.txt': 'v1\n' }, async (p, s) => {
    await s.editar('a.txt', 'claude\n')
    p.gravar('a.txt', 'claude\nminha\n')
    await s.apertar('ampliar')
    const url = s.registro.env.REVISOR_PAGINA
    const id = json(path.join(tela(p), 'dados.json')).itens[0].id
    const mandar = async o => { await pedir(url + 'acao', { metodo: 'POST', corpo: JSON.stringify(o), cab: { Origin: new URL(url).origin } }); await ate(() => json(path.join(tela(p), 'estado.json')).feitas.includes(o.n), o.n) }
    await mandar({ n: 'r1', tipo: 'recusar', ids: [id] })
    assert.equal(p.ler('a.txt').toString(), 'claude\nminha\n')
    assert.match(json(path.join(tela(p), 'estado.json')).mensagem.texto, /conflito/)
    await mandar({ n: 'r2', tipo: 'recusar', ids: [id], forcar: true })
    assert.equal(p.ler('a.txt').toString(), 'v1\n')
  })
})

test('pedido malformado é recusado', () => {
  for (const p of [null, 1, 'x', [], {}, { n: 'a' }, { n: 'a/b', tipo: 'desfazer' }, { n: 'a', tipo: 'apagar' }, { n: 'a', tipo: 'aceitar', ids: 'x' }, { n: 'a', tipo: 'aceitar', ids: [] },
    { n: 'a', tipo: 'recusar', ids: [1] }, { n: 'a', tipo: 'bloco', decisao: 'x', id: 'a', bloco: 0, versao: 'v' }, { n: 'a', tipo: 'bloco', decisao: 'aceitar', id: 'a', bloco: -1, versao: 'v' },
    { n: 'a', tipo: 'comentar', id: 'a', versao: 'v', texto: 'x', de: 3, ate: 1 }, { n: 'a', tipo: 'comentar', id: 'a', versao: 'v', texto: 'x', de: 3 }, { n: 'a', tipo: 'ide', id: 'a', linha: '1; calc' }]) assert.equal(lerPedido(p), undefined, JSON.stringify(p))
  assert.deepEqual(lerPedido({ n: 'a', tipo: 'recusar', ids: ['i'], forcar: 'sim' }), { n: 'a', pedido: { tipo: 'recusar', ids: ['i'], forcar: false } })
})
