// AO VIVO: o que o mod manda para a extensão do VS Code.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { describe, test } from 'node:test'
import { projeto, sessao } from './motor.mjs'

process.env.REVISOR_SIMULAR = '1'
const pasta = p => path.join(p.dados, fs.readdirSync(p.dados, { withFileTypes: true }).find(d => d.name.startsWith('projeto-')).name, 'ide')
const fila = p => fs.readdirSync(pasta(p)).filter(n => /^\d+-\d+\.json$/.test(n)).sort().map(n => JSON.parse(fs.readFileSync(path.join(pasta(p), n), 'utf8')))
const viva = p => { fs.mkdirSync(pasta(p), { recursive: true }); fs.writeFileSync(path.join(pasta(p), 'sinal.json'), JSON.stringify({ ide: 'code', quando: Date.now() })) }
const caso = (nome, arquivos, fn) => test(nome, async () => {
  const p = projeto(arquivos)
  try { const s = await sessao(p); s.noDesktop(); await fn(p, s) } finally { p.limpar() }
})

describe('ao vivo', { concurrency: 3 }, () => {
  caso('desligado não manda nada; ligado manda só o que cada ação mudou', { 'a.txt': 'um\r\ndois\r\ntres\r\n', 'b.txt': 'sai\n' }, async (p, s) => {
    await s.editar('a.txt', 'UM\r\ndois\r\ntres\r\n')
    assert.equal(fs.existsSync(pasta(p)), false)
    viva(p)
    assert.match(await s.aoVivo(), /AO VIVO pronto/)
    await s.editar('a.txt', 'UM\r\ndois\r\nTRES\r\n')
    await s.editar('novo.js', 'const a = 1\n')
    await s.comando(() => { p.gravar('a.txt', 'UM\r\nDOIS\r\nTRES\r\n'); p.apagar('b.txt') })
    const f = fila(p).map(m => ({ ...m, caminho: path.basename(m.caminho) }))
    assert.deepEqual(f, [
      { caminho: 'a.txt', apagado: false, antes: 'UM\ndois\ntres\n', trocas: [{ linha: 2, remover: 1, inserir: 'TRES\n' }] },
      { caminho: 'novo.js', apagado: false, antes: '', trocas: [{ linha: 0, remover: 0, inserir: 'const a = 1\n' }] },
      { caminho: 'a.txt', apagado: false, antes: 'UM\ndois\nTRES\n', trocas: [{ linha: 1, remover: 1, inserir: 'DOIS\n' }] },
      { caminho: 'b.txt', apagado: true, antes: 'sai\n', trocas: [{ linha: 0, remover: 1, inserir: '' }] },
    ])
    await s.aoVivo()
    await s.editar('a.txt', 'x\n')
    assert.equal(fila(p).length, 4)
  })

  caso('continua ligado ao reabrir o chat, e outro chat começa desligado; binário, grande e sem mudança ficam de fora', { 'a.txt': 'v1\n' }, async (p, s) => {
    await s.editar('z.txt', 'z\n')
    viva(p)
    await s.aoVivo()
    const outra = await sessao(p)
    await outra.editar('b.bin', Buffer.from([1, 0, 2]))
    await outra.editar('g.txt', 'x\n'.repeat(200000))
    await outra.editar('a.txt', 'v1\n')
    assert.equal(fila(p).length, 0)
    await outra.editar('a.txt', 'v2\n')
    assert.equal(fila(p).length, 1)
    const novo = await sessao(p, { chat: 'outro' })
    await novo.editar('a.txt', 'v3\n')
    assert.equal(fila(p).length, 1)
  })

  caso('falha ao animar não atrapalha o Claude nem a revisão', { 'a.txt': 'v1\n' }, async (p, s) => {
    await s.editar('z.txt', 'z\n')
    viva(p)
    await s.aoVivo()
    fs.rmSync(pasta(p), { recursive: true })
    fs.writeFileSync(pasta(p), 'no lugar da pasta')
    await s.editar('a.txt', 'v2\n')
    assert.deepEqual(await s.lista(), ['a.txt modificado +1 -1', 'z.txt novo +1 -0'])
    assert.doesNotMatch(await s.texto(), /pode não ter sido registrada/)
  })
})
