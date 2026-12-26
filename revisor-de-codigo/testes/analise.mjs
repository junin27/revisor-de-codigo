// Botão ANALISAR: o que é enviado, o que aparece e o que acontece quando a IA falha.
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { projeto, sessao } from './motor.mjs'

const caso = (nome, arquivos, fn) => test(nome, async () => {
  const p = projeto(arquivos)
  try { const s = await sessao(p); s.noDesktop(); await fn(p, s) } finally { p.limpar() }
})
const responder = (s, problemas) => { s.registro.ia = async () => ({ isAnswered: true, text: typeof problemas === 'string' ? problemas : JSON.stringify({ problemas }) }) }
const achado = (arquivo, linha, mais = {}) => ({ gravidade: 'alta', tipo: 'bug', arquivo, linha, problema: `falha em ${arquivo}`, sugestao: 'corrija assim', ...mais })
const VINTE = Array.from({ length: 20 }, (_, i) => `l${i + 1}\n`).join('')

describe('analisar', { concurrency: 3 }, () => {
  caso('envia só as pendências, numeradas e sem ferramentas; nada é alterado', { 'a.js': VINTE, 'b.js': 'segredo\n', 'c.js': 'sai\n' }, async (p, s) => {
    await s.editar('a.js', VINTE.replace('l10\n', 'DEZ\n'))
    await s.editar('novo.js', 'um\n')
    await s.editar('img.bin', Buffer.from([1, 0, 2]))
    await s.comando(() => p.apagar('c.js'))
    responder(s, [])
    await s.apertar('analisar')
    const { prompt, tools, schema, model } = s.registro.pedido
    assert.equal(tools, undefined)
    assert.ok(schema)
    assert.equal(model, 'modelo-da-sessao')
    assert.match(prompt, /<diff arquivo="a.js" status="modificado">\n {4}7 {3}l7\n[^]*\n {3}10 - l10\n {3}10 \+ DEZ\n/)
    assert.match(prompt, /<arquivo_atual caminho="a.js">\nl1\n/)
    assert.match(prompt, /<diff arquivo="novo.js" status="novo">\n {4}1 \+ um\n/)
    assert.match(prompt, /<diff arquivo="c.js" status="apagado">\n {4}1 - sai\n/)
    assert.doesNotMatch(prompt, /segredo/)
    assert.match(await s.texto(), /nenhum problema encontrado em 3 arquivos/)
    assert.match(await s.texto(), /Fora da análise.*img\.bin/)
    assert.equal(p.ler('a.js').toString(), VINTE.replace('l10\n', 'DEZ\n'))
    assert.equal((await s.lista()).length, 4)
  })

  caso('mostra por gravidade, com linha e sugestão; ver no diff escolhe a linha', { 'a.js': VINTE, 'b.js': VINTE }, async (p, s) => {
    await s.editar('a.js', VINTE.replace('l10\n', 'DEZ\n'))
    await s.editar('b.js', VINTE.replace('l5\n', 'CINCO\n'))
    responder(s, [achado('a.js', 10, { gravidade: 'baixa' }), achado('b.js', 5, { gravidade: 'crítica', tipo: 'segurança' }), achado('b.js', 999)])
    await s.apertar('analisar')
    const t = await s.texto()
    assert.match(t, /Análise: 3 problemas/)
    assert.ok(t.indexOf('CRÍTICA') < t.indexOf('ALTA') && t.indexOf('ALTA') < t.indexOf('BAIXA'))
    assert.match(t, /b\.js · linha 5[^]*falha em b\.js[^]*corrija assim/)
    await s.apertar('ver-problema-1')
    assert.match(await s.texto(), /b\.js · linha 5\n/)
    assert.equal(await s.temBotao('compor-fechar'), true)
    assert.deepEqual(s.registro.rolou, { in: 'revisor', to: { key: 'compor-fechar' }, block: 'center' })
    await s.apertar('ver-problema-2')
    assert.match(await s.texto(), /A linha 999 não aparece no diff atual/)
  })

  caso('levar para o chat não envia; dispensar e fechar tiram da tela', { 'a.js': 'v1\n' }, async (p, s) => {
    await s.editar('a.js', 'v2\n')
    responder(s, [achado('a.js', 1, { problema: 'usa ``` no texto' }), achado('a.js', 0)])
    await s.apertar('analisar')
    await s.apertar('levar-problemas')
    assert.match(s.registro.chat, /1\. \[alta · bug\] `a\.js`, linha 1\n````text\nusa ``` no texto\n\nSugestão: corrija assim\n````\n2\. \[alta · bug\] `a\.js`\n/)
    await s.apertar('dispensar-problema-1')
    assert.match(await s.texto(), /Análise: 1 problema\n/)
    await s.apertar('fechar-analise')
    assert.doesNotMatch(await s.texto(), /Análise:/)
  })

  caso('arquivo que mudou depois da análise é avisado; o já decidido some', { 'a.js': 'v1\n', 'b.js': 'v1\n' }, async (p, s) => {
    await s.editar('a.js', 'v2\n')
    await s.editar('b.js', 'v2\n')
    responder(s, [achado('a.js', 1), achado('b.js', 1)])
    await s.apertar('analisar')
    assert.doesNotMatch(await s.texto(), /são outras desde a análise/)
    await s.editar('a.js', 'v3\n')
    assert.match(await s.texto(), /são outras desde a análise/)
    await s.aceitar('a.js')
    assert.match(await s.texto(), /Análise: 1 problema\n/)
  })

  caso('resposta ruim ou erro nunca vira "sem problemas"', { 'a.js': 'v1\n' }, async (p, s) => {
    await s.editar('a.js', 'v2\n')
    for (const [ia, esperado] of [
      [{ isAnswered: true, text: '{"problemas":[{"gravidade":"al' }, /incompleta ou fora do formato/],
      [{ isAnswered: true, text: 'Tudo certo!' }, /incompleta ou fora do formato/],
      [{ isAnswered: true, text: JSON.stringify({ problemas: [achado('outro.js', 1)] }) }, /não estão pendentes/],
      [{ isAnswered: false, reason: 'api-error', status: 529, error: 'overloaded' }, /overloaded/],
      [{ isAnswered: false, reason: 'aborted' }, /demorou demais/],
      [{ isAnswered: false, reason: 'empty-reply' }, /não respondeu/],
    ]) {
      s.registro.ia = async () => ia
      await s.apertar('analisar')
      const t = await s.texto()
      assert.match(t, esperado)
      assert.doesNotMatch(t, /nenhum problema/)
    }
    // Campos estranhos e JSON dentro de texto ainda são aproveitados.
    responder(s, 'Aqui está:\n```json\n{"problemas":[{"arquivo":".\\\\A.js","problema":"x","gravidade":"?","linha":"1"}]}\n```')
    await s.apertar('analisar')
    assert.match(await s.texto(), /MÉDIA\nbug\na\.js\nx/)
  })

  caso('cancelar interrompe a chamada e o resultado atrasado é ignorado', { 'a.js': 'v1\n' }, async (p, s) => {
    await s.editar('a.js', 'v2\n')
    let soltar, sinal
    s.registro.ia = (_, o) => new Promise(r => { sinal = o.signal; soltar = r })
    const correndo = s.apertar('analisar')
    while (!soltar) await new Promise(r => setTimeout(r, 5))
    assert.match(await s.texto(), /Analisando 1 arquivo…/)
    assert.equal(await s.temBotao('analisar'), false)
    await s.apertar('cancelar-analise')
    assert.equal(sinal.aborted, true)
    responder(s, [achado('a.js', 1)])
    await s.apertar('analisar')
    soltar({ isAnswered: true, text: '{"problemas":[]}' })
    await correndo
    assert.match(await s.texto(), /Análise: 1 problema\n/)
  })

  caso('mudanças demais: o que não coube é dito', {}, async (p, s) => {
    await s.editar('a.txt', 'x'.repeat(99).concat('\n').repeat(1500))
    await s.editar('b.txt', 'y'.repeat(99).concat('\n').repeat(1500))
    responder(s, [])
    await s.apertar('analisar')
    assert.ok(s.registro.pedido.prompt.length < 250000)
    assert.match(await s.texto(), /encontrado em 1 arquivo\n[^]*Fora da análise.*b\.txt/)
  })
})
