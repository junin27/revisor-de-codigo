// A escolha de cada chat: tudo começa desligado e, desligado, o mod não faz nada.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { describe, test } from 'node:test'
import { projeto, sessao } from './motor.mjs'

const caso = (nome, arquivos, fn) => test(nome, async () => {
  const p = projeto(arquivos)
  try { await fn(p) } finally { p.limpar() }
})
const novo = (p, chat) => sessao(p, { chat, config: null })

describe('configuração por chat', { concurrency: 3 }, () => {
  caso('chat novo vem desligado: não registra, não roda git, não abre painel', { 'a.txt': 'v1\n' }, async p => {
    const s = await novo(p, 'um'); s.noDesktop()
    await s.editar('a.txt', 'v2\n')
    await s.comando(() => p.gravar('b.txt', 'b\n'))
    assert.equal(s.registro.aberturas, 0)
    assert.equal(s.registro.processos.length, 0)
    assert.equal(fs.existsSync(p.dados), false)
    await s.olhar()
    assert.equal(s.registro.aberturas, 1)
    const t = await s.texto()
    assert.match(t, /Tela inicial/)
    assert.match(t, /DESATIVADO/)
    assert.doesNotMatch(t, /(?<!DES)ATIVADO/)
    assert.match(t, /Ative a revisão primeiro/)
    assert.equal(await s.temBotao('ao-vivo'), false)
    assert.equal(await s.temBotao('ir-revisao'), false)
  })

  caso('ativar vale só para aquele chat, fica guardado e desliga de volta', { 'a.txt': 'v1\n' }, async p => {
    const s = await novo(p, 'um'); s.noDesktop()
    await s.olhar()
    await s.apertar('ativar')
    assert.match(await s.texto(), /DESATIVADO/) // o AO VIVO continua desligado
    assert.equal(await s.temBotao('ao-vivo'), true)
    await s.editar('a.txt', 'v2\n')
    // A primeira mudança leva da configuração para a revisão.
    assert.deepEqual(await s.lista(), ['a.txt modificado +1 -1'])

    const reaberto = await novo(p, 'um')
    assert.deepEqual(await reaberto.lista(), ['a.txt modificado +1 -1'])

    const outro = await novo(p, 'dois')
    await outro.editar('c.txt', 'c\n')
    await outro.olhar()
    assert.match(await outro.texto(), /1 arquivo já registrado neste projeto espera/)
    await outro.apertar('ir-revisao')
    assert.match(await outro.texto(), /desativado neste chat/)
    assert.deepEqual(await outro.lista(), ['a.txt modificado +1 -1'])
    await outro.recusar('a.txt')
    assert.equal(p.ler('a.txt').toString(), 'v1\n')

    await reaberto.apertar('configurar')
    await reaberto.apertar('ativar')
    await reaberto.editar('d.txt', 'd\n')
    assert.match(await reaberto.texto(), /Tela inicial/)
    assert.equal(await reaberto.temBotao('ir-revisao'), false)
  })

  caso('escolha estragada no disco vale como desligado', {}, async p => {
    const s = await sessao(p, { config: 'x' })
    await s.editar('a.txt', 'a\n')
    assert.equal(s.registro.aberturas, 0)
  })
})
