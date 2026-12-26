import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { describe, test } from 'node:test'
import { EXTENSAO } from '../hooks/aovivo.ts'
import { comparar, lerNovidades } from '../hooks/atualizacao.ts'
import { projeto, sessao } from './motor.mjs'

const raiz = path.resolve(import.meta.dirname, '..')
const json = f => JSON.parse(fs.readFileSync(path.join(raiz, f), 'utf8'))
const atual = json('.claude-plugin/plugin.json').version
const dorme = ms => new Promise(r => setTimeout(r, ms))
const caso = (nome, fn) => test(nome, async () => {
  const p = projeto({ 'a.txt': 'v1\n' })
  try { await fn(p) } finally { p.sessoes.forEach(s => s.fechar()); await dorme(300); p.limpar() }
})
const NOVA = JSON.stringify([{ versao: '99.0.0', itens: ['Coisa boa\u001b[31m'] }, { versao: atual, itens: ['velha'] }])

test('o que vai para o GitHub está coerente', () => {
  assert.equal(json('novidades.json')[0].versao, atual, 'novidades.json precisa começar pela versão do plugin.json')
  assert.ok(json('novidades.json')[0].itens.length > 0)
  assert.ok(fs.existsSync(path.join(raiz, 'extensao', `${EXTENSAO}.vsix`)))
  assert.equal(EXTENSAO, `claude-ao-vivo-${json('../vscode-ao-vivo/package.json').version}`)
})

test('compara versões por número e ignora o que vier malformado', () => {
  assert.ok(comparar('0.10.0', '0.9.9') > 0 && comparar('1.0.0', '1.0.0') === 0)
  const lista = JSON.stringify([null, 1, { versao: '1.0.0; calc', itens: ['x'] }, { versao: '0.2.0', itens: 'x' }, { versao: '0.10.0', itens: [1, 'ok'] }, { versao: '0.1.0', itens: ['igual'] }])
  assert.deepEqual(lerNovidades(lista, '0.1.0'), [{ versao: '0.10.0', itens: ['ok'] }, { versao: '0.2.0', itens: [] }])
  assert.throws(() => lerNovidades('{}', '0.1.0'))
})

describe('atualização', { concurrency: 3 }, () => {
  caso('o clique acha uma versão que acabou de sair, mesmo com a cópia velha no endereço comum', async p => {
    p.github = JSON.stringify([{ versao: atual, itens: ['x'] }])
    p.api = { ok: true, status: 200, headers: {}, text: NOVA }
    const s = await sessao(p); s.noDesktop()
    await s.texto(); await dorme(200)
    assert.match(await s.texto(), /VERIFICAR ATUALIZAÇÃO/)
    await s.apertar('atualizacao')
    assert.match(await s.texto(), /versão 99\.0\.0/)
    // Limite de consultas estourado: vale o endereço comum.
    p.api = { ok: false, status: 403, headers: {}, text: '{"message":"rate limit"}' }
    p.github = JSON.stringify([{ versao: '98.0.0', itens: ['y'] }])
    await s.apertar('atualizacao')
    assert.match(await s.texto(), /versão 98\.0\.0/)
  })

  caso('avisa no botão, mostra o que mudou, atualiza e recarrega', async p => {
    p.github = NOVA
    const pedidos = []
    let versao = atual
    p.claude = a => {
      pedidos.push(a)
      if (a.startsWith('plugin update')) versao = '99.0.0'
      return { exitCode: 0, stderr: '', stdout: a.includes('list') ? JSON.stringify([{ id: 'outro@x', version: '1.0.0', scope: 'user' }, { id: 'revisor-de-codigo@junin27', version: versao, scope: 'user' }]) : 'ok' }
    }
    const s = await sessao(p); s.noDesktop()
    await s.texto(); await dorme(200)
    assert.match(await s.texto(), /ATUALIZAÇÃO DISPONÍVEL \(1\)/)
    assert.doesNotMatch(await s.texto(), /Coisa boa/)
    await s.apertar('atualizacao')
    assert.match(await s.texto(), /Tem uma atualização nova: versão 99\.0\.0/)
    assert.match(await s.texto(), /• Coisa boa/)
    assert.deepEqual(pedidos, [], 'nada é instalado sem a pessoa pedir')
    await s.apertar('atualizar-plugin')
    assert.deepEqual(pedidos, ['plugin list --json', 'plugin marketplace update junin27', 'plugin update revisor-de-codigo@junin27 --scope user', 'plugin list --json'])
    assert.match(await s.texto(), /Versão 99\.0\.0 instalada/)
    await s.apertar('recarregar-plugin')
    assert.equal(s.registro.chat, '/reload-plugins')
    assert.match(await s.texto(), /Aperte Enter/)
    s.registro.chat = 'meu rascunho'
    await s.apertar('recarregar-plugin')
    assert.equal(s.registro.chat, 'meu rascunho')
    assert.match(await s.texto(), /Digite \/reload-plugins/)
  })
  caso('em dia, sem internet e instalação por pasta: diz o que houve', async p => {
    const s = await sessao(p); s.noDesktop()
    await s.apertar('atualizacao')
    assert.match(await s.texto(), /Não deu para verificar: sem internet no teste/)
    p.github = JSON.stringify([{ versao: atual, itens: ['x'] }])
    await s.apertar('atualizacao')
    assert.match(await s.texto(), /Você já tem a versão mais nova/)
    p.github = NOVA
    p.claude = () => ({ exitCode: 0, stderr: '', stdout: JSON.stringify([{ id: 'revisor-de-codigo@junin27', version: atual, scope: 'user', readFromFolder: 'D:\\x' }]) })
    await s.apertar('atualizacao'); await s.apertar('atualizar-plugin')
    assert.match(await s.texto(), /git pull/)
    p.claude = () => ({ exitCode: 1, stderr: 'sem rede', stdout: '' })
    await s.apertar('atualizar-plugin')
    assert.match(await s.texto(), /Não deu certo: sem rede/)
  })
  caso('sozinho consulta uma vez por hora, somando todos os chats', async p => {
    p.github = NOVA
    const a = await sessao(p); await a.texto(); await dorme(200)
    const b = await sessao(p, { chat: 'outro' }); await b.texto(); await dorme(200)
    assert.equal(a.registro.buscas.length + b.registro.buscas.length, 1)
    assert.match(await b.texto(), /ATUALIZAÇÃO DISPONÍVEL/)
  })
})
