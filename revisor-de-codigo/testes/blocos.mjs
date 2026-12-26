// Aceitar e recusar um bloco por vez, em disco real.
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { blocos, comparar } from '../hooks/diff.ts'
import { projeto, sessao } from './motor.mjs'

const caso = (nome, arquivos, fn) => test(nome, async () => {
  const p = projeto(arquivos)
  try { await fn(p, async () => { const s = await sessao(p); s.noDesktop(); return s }) } finally { p.limpar() }
})

const numeradas = (n, troca = {}, fim = '\n') => Array.from({ length: n }, (_, i) => `${troca[i + 1] ?? `linha ${i + 1}`}${fim}`).join('')
const ORIGINAL = numeradas(30)
const CLAUDE = numeradas(30, { 5: 'CINCO', 15: 'QUINZE\nEXTRA', 25: 'VINTE E CINCO' })
const barras = async s => (await s.nos()).filter(n => n.props.key?.startsWith('recusar-bloco-')).length

test('blocos: só uma linha igual no meio não separa', () => {
  const de = (a, b) => blocos(comparar([...a], [...b]))
  assert.deepEqual(de('abcde', 'aBcDe'), { de: [0, 1, 1, 1, 1, 1, 0], total: 1 })
  assert.equal(de('abcde', 'aBcdE').total, 2)
  assert.equal(de('abc', 'abc').total, 0)
})

describe('blocos em disco real', { concurrency: 3 }, () => {
  caso('recusar um bloco devolve só aquele pedaço; desfazer traz de volta', { 'a.txt': ORIGINAL }, async (p, abrir) => {
    const s = await abrir()
    await s.editar('a.txt', CLAUDE)
    assert.equal(await barras(s), 3)
    assert.match(await s.texto(), /3 blocos: os botões/)
    await s.apertar('recusar-bloco-2')
    assert.equal(p.ler('a.txt').toString(), numeradas(30, { 5: 'CINCO', 25: 'VINTE E CINCO' }))
    assert.deepEqual(await s.lista(), ['a.txt modificado +2 -2'])
    assert.equal(await barras(s), 2)
    assert.doesNotMatch(await s.texto(), /Conflito/)
    await s.apertar('desfazer')
    assert.equal(p.ler('a.txt').toString(), CLAUDE)
    assert.equal(await barras(s), 3)
    await s.apertar('recusar')
    assert.equal(p.ler('a.txt').toString(), ORIGINAL)
  })

  caso('aceitar um bloco não toca no arquivo e vira a nova referência', { 'a.txt': ORIGINAL }, async (p, abrir) => {
    let s = await abrir()
    await s.editar('a.txt', CLAUDE)
    await s.apertar('aceitar-bloco-2')
    assert.equal(p.ler('a.txt').toString(), CLAUDE)
    assert.deepEqual(await s.lista(), ['a.txt modificado +2 -2'])
    // Recusar o arquivo depois disso preserva o bloco aceito, mesmo reabrindo.
    s = await abrir()
    await s.apertar('recusar')
    assert.equal(p.ler('a.txt').toString(), numeradas(30, { 15: 'QUINZE\nEXTRA' }))
    await s.apertar('desfazer')
    assert.equal(p.ler('a.txt').toString(), CLAUDE)
    assert.deepEqual(await s.lista(), ['a.txt modificado +2 -2'])
  })

  caso('desfazer o aceite de um bloco, também depois de nova edição do Claude', { 'a.txt': ORIGINAL }, async (p, abrir) => {
    let s = await abrir()
    await s.editar('a.txt', CLAUDE)
    await s.apertar('aceitar-bloco-1')
    s = await abrir()
    await s.apertar('desfazer')
    assert.equal(await barras(s), 3)
    await s.apertar('aceitar-bloco-1')
    await s.editar('a.txt', CLAUDE.replace('linha 30', 'TRINTA'))
    await s.apertar('desfazer')
    await s.apertar('recusar')
    assert.equal(p.ler('a.txt').toString(), ORIGINAL)
  })

  caso('decidir todos os blocos tira o arquivo da lista', { 'a.txt': ORIGINAL, 'b.txt': ORIGINAL }, async (p, abrir) => {
    const s = await abrir()
    for (const [nome, botao] of [['a.txt', 'aceitar'], ['b.txt', 'recusar']]) {
      await s.editar(nome, numeradas(30, { 5: 'X', 25: 'Y' }))
      await s.apertar(`${botao}-bloco-1`)
      // Sobrou um bloco: decidir o arquivo é decidir o bloco.
      assert.equal(await barras(s), 0)
      await s.apertar(botao)
      assert.deepEqual(await s.lista(), [])
    }
    assert.equal(p.ler('a.txt').toString(), numeradas(30, { 5: 'X', 25: 'Y' }))
    assert.equal(p.ler('b.txt').toString(), ORIGINAL)
  })

  caso('conflito: recusar o bloco pergunta antes, e o aviso continua depois', { 'a.txt': ORIGINAL }, async (p, abrir) => {
    const s = await abrir()
    await s.editar('a.txt', CLAUDE)
    const meu = CLAUDE.replace('linha 30', 'minha linha')
    p.gravar('a.txt', meu)
    await s.olhar()
    await s.apertar('recusar-bloco-1')
    assert.equal(p.ler('a.txt').toString(), meu, 'só pediu confirmação')
    await s.apertar('cancelar')
    await s.apertar('recusar-bloco-1')
    await s.apertar('confirmar-bloco')
    assert.equal(p.ler('a.txt').toString(), meu.replace('CINCO\n', 'linha 5\n').replace('VINTE E linha 5', 'VINTE E CINCO'))
    assert.match(await s.texto(), /Conflito/)
    assert.equal(await s.temBotao('recusar'), false)
    await s.apertar('desfazer')
    assert.equal(p.ler('a.txt').toString(), meu)
    assert.match(await s.texto(), /Conflito/)
  })

  caso('o arquivo mudou sem o painel perceber: nada é gravado nem aceito', { 'a.txt': ORIGINAL }, async (p, abrir) => {
    for (const tipo of ['aceitar', 'recusar']) {
      const s = await abrir()
      await s.editar('a.txt', CLAUDE)
      const meu = `minha\n${CLAUDE}`
      p.gravar('a.txt', meu)
      await s.apertar(`${tipo}-bloco-2`)
      assert.equal(p.ler('a.txt').toString(), meu)
      assert.match(await s.texto(), /acabou de mudar; confira o diff de novo/)
      assert.deepEqual(await s.lista(), ['a.txt ⚠ conflito modificado +5 -3'])
      await s.apertar('restaurar'); await s.apertar('confirmar-conflito')
    }
  })

  caso('cópia do original danificada: não toca no arquivo', { 'a.txt': ORIGINAL }, async (p, abrir) => {
    const s = await abrir()
    await s.editar('a.txt', CLAUDE)
    const fs = await import('node:fs')
    for (const f of fs.readdirSync(p.dados, { recursive: true })) if (/originais[\\/]./.test(f)) fs.writeFileSync(`${p.dados}/${f}`, 'estragado')
    await s.apertar('recusar-bloco-1')
    assert.equal(p.ler('a.txt').toString(), CLAUDE)
    assert.match(await s.texto(), /danificada/)
  })

  caso('codificação trocada, arquivo novo e apagado: só o arquivo inteiro', { 'a.txt': ORIGINAL, 'c.txt': ORIGINAL }, async (p, abrir) => {
    const s = await abrir()
    await s.editar('a.txt', Buffer.from(`\uFEFF${CLAUDE}`, 'utf16le'))
    await s.editar('b.txt', CLAUDE)
    await s.comando(() => p.apagar('c.txt'))
    for (const n of ['a.txt', 'b.txt', 'c.txt']) { await s.escolher(n); assert.equal(await barras(s), 0, n) }
  })

  caso('recusar um bloco durante um comando não confunde a captura', { 'a.txt': ORIGINAL }, async (p, abrir) => {
    const s = await abrir()
    await s.editar('a.txt', CLAUDE)
    await s.comando(() => s.apertar('recusar-bloco-1'))
    assert.deepEqual(await s.lista(), ['a.txt modificado +3 -2'])
    assert.doesNotMatch(await s.texto(), /Conflito/)
    await s.apertar('recusar')
    assert.equal(p.ler('a.txt').toString(), ORIGINAL)
  })

  caso('escolher linhas no meio de um bloco não repete os botões dele', { 'a.txt': ORIGINAL }, async (p, abrir) => {
    const s = await abrir()
    await s.editar('a.txt', CLAUDE)
    await s.marcar(3, 3)
    assert.equal(await barras(s), 3)
    const linhas = (await s.nos()).filter(n => n.tipo === 'Client').flatMap(n => n.props.props.linhas)
    assert.equal(linhas.filter(l => l.t === '+').length, 4)
  })

  caso('botões ficam na altura do bloco, sem ocupar linhas do código', { 'a.txt': ORIGINAL }, async (p, abrir) => {
    const s = await abrir()
    await s.editar('a.txt', CLAUDE)
    const todas = async () => (await s.nos()).filter(n => n.tipo === 'Client').flatMap(n => n.props.props.linhas)
    const topos = async () => (await s.nos()).filter(n => n.props.position === 'absolute').map(n => n.props.top)
    const inicios = (await todas()).flatMap((l, i, ls) => (l.b && l.b !== ls[i - 1]?.b ? [i] : []))
    assert.equal(inicios.length, 3)
    assert.deepEqual(await topos(), inicios)
    assert.equal((await s.nos()).filter(n => n.tipo === 'Client').length, 1)
    // Quebrando linhas, cada bloco começa um pedaço e os botões ficam no topo dele.
    await s.apertar('quebrar')
    assert.deepEqual(await topos(), [0, 0, 0])
    const donos = (await s.nos()).filter(n => n.props.position === 'relative').map(n => n.filhos[0].props.props.linhas[0].b)
    assert.deepEqual(donos, [1, 2, 3])
    await s.apertar('recusar-bloco-2')
    assert.equal(p.ler('a.txt').toString(), numeradas(30, { 5: 'CINCO', 25: 'VINTE E CINCO' }))
  })

  // Codificações de verdade, decididas em ordem sorteada e conferidas byte a byte.
  const bytes = {
    'UTF-8': t => Buffer.from(t), 'UTF-8 com BOM': t => Buffer.from(`\uFEFF${t}`), ANSI: t => Buffer.from(t, 'latin1'),
    'UTF-16 LE': t => Buffer.from(`\uFEFF${t}`, 'utf16le'), 'UTF-16 BE': t => Buffer.from(`\uFEFF${t}`, 'utf16le').swap16(),
  }
  let semente = 11
  const sorte = n => (semente = (semente * 1103515245 + 12345) & 0x7fffffff) % n
  for (const [nome, em] of Object.entries(bytes)) for (const quebra of ['\r\n', '\n']) {
    const planos = Array.from({ length: 4 }, () => {
      const pedacos = Array.from({ length: 2 + sorte(5) }, (_, i) => ({
        igual: `ção ${i}a${quebra}ção ${i}b${quebra}`,
        antes: sorte(3) ? `velha ã ${i}${quebra}` : '', depois: `nova é ${i}${sorte(2) ? '\n' : quebra}`, aceitar: sorte(2) === 1,
      }))
      return { pedacos, ordem: pedacos.map((_, i) => i).sort(() => sorte(3) - 1), fim: sorte(2) ? 'fim õ\nx' : `fim õ${quebra}` }
    })
    caso(`${nome} ${quebra === '\n' ? 'LF' : 'CRLF'}: cada bloco volta ou fica byte a byte`, {}, async (p, abrir) => {
      const s = await abrir()
      for (const [k, { pedacos, ordem, fim }] of planos.entries()) {
        const montar = lado => em(pedacos.map(x => x.igual + x[lado(x)]).join('') + fim)
        p.gravar(`f${k}`, montar(() => 'antes'))
        await s.editar(`f${k}`, montar(() => 'depois'))
        const restam = pedacos.map((_, i) => i)
        const feitos = new Set()
        for (const i of ordem) {
          const { aceitar } = pedacos[i]
          const acao = aceitar ? 'aceitar' : 'recusar'
          await s.apertar(restam.length > 1 ? `${acao}-bloco-${restam.indexOf(i) + 1}` : acao)
          restam.splice(restam.indexOf(i), 1)
          feitos.add(i)
          const esperado = montar(x => (feitos.has(pedacos.indexOf(x)) && !x.aceitar ? 'antes' : 'depois'))
          assert.deepEqual(p.ler(`f${k}`), esperado, `arquivo ${k}, bloco ${i}`)
        }
        assert.deepEqual(await s.lista(), [])
      }
    })
  }
})
