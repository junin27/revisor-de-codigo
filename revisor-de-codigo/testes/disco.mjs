import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { describe, test } from 'node:test'
import { projeto, sessao } from './motor.mjs'

const caso = (nome, arquivos, fn) => test(nome, async () => {
  const p = projeto(arquivos)
  try { await fn(p, () => sessao(p)) } finally { p.limpar() }
})
const git = (p, ...a) => execFileSync('git', a, { cwd: p.raiz, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

describe('revisor em disco real', { concurrency: 3 }, () => {
caso('arquivo novo: aparece como novo e recusar apaga', {}, async (p, abrir) => {
  const s = await abrir()
  await s.editar('src/novo.js', 'um\ndois\n')
  assert.deepEqual(await s.lista(), ['src/novo.js novo +2 -0'])
  assert.equal(await s.codigo(), '@@ -0,0 +1,2 @@\n+um\n+dois\n')
  assert.equal(s.registro.aberturas, 1)
  await s.recusar('src/novo.js')
  assert.equal(p.existe('src/novo.js'), false)
  assert.match(await s.texto(), /Nenhuma mudança pendente/)
})

caso('arquivo modificado: recusar restaura o original', { 'a.txt': '1\n2\n3\n' }, async (p, abrir) => {
  const s = await abrir()
  await s.editar('a.txt', '1\nDOIS\n3\n')
  assert.deepEqual(await s.lista(), ['a.txt modificado +1 -1'])
  assert.equal(await s.codigo(), '@@ -1,3 +1,3 @@\n 1\n-2\n+DOIS\n 3\n')
  await s.recusar('a.txt')
  assert.equal(p.ler('a.txt').toString(), '1\n2\n3\n')
})

caso('arquivo apagado pelo terminal: recusar recria', { 'a.txt': 'conteúdo\n' }, async (p, abrir) => {
  const s = await abrir()
  await s.comando(() => p.apagar('a.txt'))
  assert.deepEqual(await s.lista(), ['a.txt apagado +0 -1'])
  await s.recusar('a.txt')
  assert.equal(p.ler('a.txt').toString(), 'conteúdo\n')
})

caso('várias edições no mesmo arquivo formam um único diff contra o original', { 'a.txt': 'a\nb\nc\n' }, async (p, abrir) => {
  const s = await abrir()
  await s.editar('a.txt', 'A\nb\nc\n')
  await s.editar('a.txt', 'A\nb\nC\n')
  await s.comando(() => p.gravar('a.txt', 'A\nb\nC\nd\n'))
  assert.deepEqual(await s.lista(), ['a.txt modificado +3 -2'])
  await s.recusar('a.txt')
  assert.equal(p.ler('a.txt').toString(), 'a\nb\nc\n')
})

caso('aceitar mantém a mudança e vira a nova referência', { 'a.txt': 'v1\n' }, async (p, abrir) => {
  const s = await abrir()
  await s.editar('a.txt', 'v2\n')
  await s.aceitar('a.txt')
  assert.equal(p.ler('a.txt').toString(), 'v2\n')
  assert.deepEqual(await s.lista(), [])
  await s.editar('a.txt', 'v3\n')
  await s.recusar('a.txt')
  assert.equal(p.ler('a.txt').toString(), 'v2\n')
})

caso('desfeita pelo próprio Claude: some da lista', { 'a.txt': 'v1\n' }, async (p, abrir) => {
  const s = await abrir()
  await s.editar('a.txt', 'v2\n')
  await s.editar('a.txt', 'v1\n')
  assert.deepEqual(await s.lista(), [])
})

caso('terminal: novo, alterado e apagado no mesmo comando', { 'a.txt': 'a\n', 'b.txt': 'b\n', 'c.txt': 'c\n' }, async (p, abrir) => {
  const s = await abrir()
  await s.comando(() => { p.gravar('a.txt', 'A\n'); p.apagar('b.txt'); p.gravar('pasta ç/n v.txt', 'n\n') })
  assert.deepEqual(await s.lista(), ['a.txt modificado +1 -1', 'b.txt apagado +0 -1', 'pasta ç/n v.txt novo +1 -0'])
  for (const n of ['a.txt', 'b.txt', 'pasta ç/n v.txt']) await s.recusar(n)
  assert.equal(p.ler('a.txt').toString(), 'a\n')
  assert.equal(p.ler('b.txt').toString(), 'b\n')
  assert.equal(p.existe('pasta ç/n v.txt'), false)
})

caso('CRLF, BOM e codificação voltam byte a byte, por edição e por terminal', {
  '.gitattributes': '* text=auto eol=lf\n',
  'crlf.txt': 'um\r\ndois\r\n',
  'bom.txt': Buffer.from([0xef, 0xbb, 0xbf, 0x61, 0x0d, 0x0a]),
  'ansi.txt': Buffer.from('ação\r\n', 'latin1'),
  'u16.txt': Buffer.from('\uFEFFolá\r\n', 'utf16le'),
}, async (p, abrir) => {
  const nomes = ['crlf.txt', 'bom.txt', 'ansi.txt', 'u16.txt']
  const antes = Object.fromEntries(nomes.map(n => [n, p.ler(n)]))
  const s = await abrir()
  for (const via of ['editar', 'comando']) {
    for (const n of nomes) {
      if (via === 'editar') await s.editar(n, 'trocado\n')
      else await s.comando(() => p.gravar(n, 'trocado\n'))
    }
    assert.equal((await s.lista()).length, 4)
    await s.escolher('ansi.txt')
    assert.match(await s.texto(), /-ação/)
    await s.escolher('u16.txt')
    assert.match(await s.texto(), /-olá/)
    for (const n of nomes) await s.recusar(n)
    for (const n of nomes) assert.deepEqual(p.ler(n), antes[n], `${via} ${n}`)
  }
})

caso('só a quebra de linha mudou: explica no painel', { 'a.txt': 'x\r\ny\r\n' }, async (p, abrir) => {
  const s = await abrir()
  await s.editar('a.txt', 'x\ny\n')
  assert.match(await s.texto(), /quebras de linha mudaram: CRLF → LF/)
})

caso('conflito: edição do usuário depois do Claude não é sobrescrita', { 'a.txt': 'v1\n' }, async (p, abrir) => {
  const s = await abrir()
  await s.editar('a.txt', 'claude\n')
  p.gravar('a.txt', 'claude\nminha linha\n')
  await s.olhar()
  assert.match(await s.texto(), /Conflito/)
  assert.equal(await s.temBotao('recusar'), false)
  await s.apertar('restaurar')
  assert.equal(p.ler('a.txt').toString(), 'claude\nminha linha\n', 'só pediu confirmação')
  await s.apertar('confirmar-conflito')
  assert.equal(p.ler('a.txt').toString(), 'v1\n')
  await s.apertar('desfazer')
  assert.equal(p.ler('a.txt').toString(), 'claude\nminha linha\n')
  assert.match(await s.texto(), /Conflito/)
  await s.apertar('manter')
  assert.equal(p.ler('a.txt').toString(), 'claude\nminha linha\n')
  assert.deepEqual(await s.lista(), [])
})

caso('conflito: vale mesmo sem o painel ter percebido a edição', { 'a.txt': 'v1\n' }, async (p, abrir) => {
  const s = await abrir()
  await s.editar('a.txt', 'claude\n')
  const velho = (await s.nos()).find(n => n.props.key === 'recusar')
  p.gravar('a.txt', 'minha\n')
  await velho.props.onPress()
  assert.equal(p.ler('a.txt').toString(), 'minha\n')
  assert.match(await s.texto(), /Sem alteração: a.txt \(conflito/)
})

caso('conflito: continua marcado se o Claude editar de novo por cima', { 'a.txt': 'v1\n' }, async (p, abrir) => {
  const s = await abrir()
  await s.editar('a.txt', 'v2\n')
  p.gravar('a.txt', 'v2\nminha\n')
  await s.editar('a.txt', 'v3\nminha\n')
  await s.escolher('a.txt')
  assert.equal(await s.temBotao('recusar'), false)
  await s.apertar('recusar-tudo')
  await s.apertar('confirmar-tudo')
  assert.equal(p.ler('a.txt').toString(), 'v3\nminha\n')
})

caso('edição do usuário fora de comando não vira mudança do Claude', { 'a.txt': 'v1\n', 'b.txt': 'b\n' }, async (p, abrir) => {
  const s = await abrir()
  p.gravar('b.txt', 'minha\n')
  await s.comando(() => p.gravar('a.txt', 'v2\n'))
  assert.deepEqual(await s.lista(), ['a.txt modificado +1 -1'])
})

caso('pendências continuam ao reabrir o app', { 'a.txt': 'v1\n' }, async (p, abrir) => {
  await (await abrir()).editar('a.txt', 'v2\n')
  const s = await abrir()
  assert.deepEqual(await s.lista(), ['a.txt modificado +1 -1'])
  assert.ok(s.registro.aberturas >= 1)
  await s.recusar('a.txt')
  assert.equal(p.ler('a.txt').toString(), 'v1\n')
})

caso('app fechado no meio de uma edição: a mudança não se perde', { 'a.txt': 'v1\n' }, async (p, abrir) => {
  const s = await abrir()
  void s.claude('Edit', { file_path: p.p('a.txt') }, () => { p.gravar('a.txt', 'v2\n'); return new Promise(() => {}) })
  while (p.ler('a.txt').toString() !== 'v2\n') await new Promise(r => setTimeout(r, 20))
  const t = await abrir()
  await t.recusar('a.txt')
  assert.equal(p.ler('a.txt').toString(), 'v1\n')
})

caso('binário e arquivo muito grande: avisa, sem diff, e recusar funciona', {
  'img.bin': Buffer.from([1, 0, 2, 0, 255]), 'grande.txt': 'linha\n'.repeat(1_000_000), 'medio.txt': 'x\n'.repeat(700_000),
}, async (p, abrir) => {
  const antes = p.ler('grande.txt')
  const s = await abrir()
  await s.editar('img.bin', Buffer.from([9, 0, 9]))
  await s.comando(() => { p.gravar('grande.txt', 'pequeno\n'); p.gravar('medio.txt', 'y\n') })
  await s.escolher('img.bin')
  assert.match(await s.texto(), /Arquivo binário/)
  for (const n of ['grande.txt', 'medio.txt']) {
    await s.escolher(n)
    assert.match(await s.texto(), /muito grande/)
  }
  for (const n of ['img.bin', 'grande.txt', 'medio.txt']) await s.recusar(n)
  assert.deepEqual(p.ler('img.bin'), Buffer.from([1, 0, 2, 0, 255]))
  assert.ok(p.ler('grande.txt').equals(antes))
})

caso('git do projeto não é tocado e o .gitignore é respeitado', { 'a.txt': 'v1\n', '.gitignore': 'dist/\n' }, async (p, abrir) => {
  git(p, 'init', '-q')
  git(p, '-c', 'core.autocrlf=false', 'add', '.')
  git(p, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'um')
  const foto = () => {
    const saida = {}
    for (const f of fs.readdirSync(p.p('.git'), { recursive: true, withFileTypes: true })) {
      if (f.isFile()) { const c = path.join(f.parentPath, f.name); saida[c] = fs.readFileSync(c).toString('hex') }
    }
    return saida
  }
  const antes = foto()
  const s = await abrir()
  await s.comando(() => { p.gravar('a.txt', 'v2\n'); p.gravar('dist/x.js', 'x\n') })
  assert.deepEqual(await s.lista(), ['a.txt modificado +1 -1'])
  await s.recusar('a.txt')
  assert.deepEqual(foto(), antes)
  assert.ok(!s.registro.processos.some(a => a.includes('commit')))
})

caso('repositório aninhado: avisa e continua capturando o resto', { 'a.txt': 'v1\n', 'sub/x.txt': 'x\n' }, async (p, abrir) => {
  execFileSync('git', ['init', '-q'], { cwd: p.p('sub') })
  const s = await abrir()
  await s.comando(() => p.gravar('a.txt', 'v2\n'))
  assert.deepEqual(await s.lista(), ['a.txt modificado +1 -1'])
  assert.match(await s.texto(), /repositório git dentro do projeto/)
})

caso('sem git instalado: avisa no painel e as edições seguem funcionando', { 'a.txt': 'v1\n' }, async (p, abrir) => {
  p.semGit = true
  const s = await abrir()
  await s.editar('a.txt', 'v2\n')
  assert.match(await s.texto(), /comandos de terminal não estão sendo detectadas/)
  await s.recusar('a.txt')
  assert.equal(p.ler('a.txt').toString(), 'v1\n')
})

caso('comando em segundo plano gera aviso', {}, async (p, abrir) => {
  const s = await abrir()
  await s.comando(() => {}, { run_in_background: true })
  assert.match(await s.texto(), /segundo plano/)
})

caso('recusar durante um comando não vira uma nova pendência', { 'a.txt': 'v1\n' }, async (p, abrir) => {
  const s = await abrir()
  await s.editar('a.txt', 'v2\n')
  await s.comando(() => s.recusar('a.txt'))
  assert.equal(p.ler('a.txt').toString(), 'v1\n')
  assert.deepEqual(await s.lista(), [])
})

caso('comandos em paralelo não perdem mudanças', { 'a.txt': 'a\n', 'b.txt': 'b\n' }, async (p, abrir) => {
  const s = await abrir()
  await Promise.all([
    s.comando(() => p.gravar('a.txt', 'A\n')),
    s.comando(() => p.gravar('b.txt', 'B\n')),
    s.editar('c.txt', 'c\n'),
  ])
  assert.deepEqual(await s.lista(), ['a.txt modificado +1 -1', 'b.txt modificado +1 -1', 'c.txt novo +1 -0'])
  for (const n of ['a.txt', 'b.txt']) await s.recusar(n)
  assert.equal(p.ler('a.txt').toString() + p.ler('b.txt'), 'a\nb\n')
})

caso('cópia do original danificada: não toca no arquivo', { 'a.txt': 'v1\n' }, async (p, abrir) => {
  const s = await abrir()
  await s.editar('a.txt', 'v2\n')
  const proj = fs.readdirSync(p.dados).find(n => n.startsWith('projeto-'))
  const dir = path.join(p.dados, proj, 'originais')
  for (const f of fs.readdirSync(dir)) fs.writeFileSync(path.join(dir, f), 'estragado')
  await s.recusar('a.txt')
  assert.equal(p.ler('a.txt').toString(), 'v2\n')
  assert.match(await s.texto(), /danificada/)
})

caso('ferramenta que falha sem alterar nada não deixa pendência, e o erro passa', { 'a.txt': 'v1\n' }, async (p, abrir) => {
  const s = await abrir()
  await assert.rejects(s.claude('Edit', { file_path: p.p('a.txt') }, () => { throw new Error('falhou') }), /falhou/)
  assert.deepEqual(await s.lista(), [])
})

caso('anterior e próxima percorrem os arquivos em círculo', {}, async (p, abrir) => {
  const s = await abrir()
  for (const n of ['a', 'b', 'c']) await s.editar(n, `${n}\n`)
  const atual = async () => (await s.codigo()).at(-2)
  assert.equal(await atual(), 'a')
  await s.apertar('proxima'); assert.equal(await atual(), 'b')
  await s.apertar('proxima'); await s.apertar('proxima'); assert.equal(await atual(), 'a')
  await s.apertar('anterior'); assert.equal(await atual(), 'c')
})

caso('recusar tudo pede confirmação, deixa conflitos de fora e pode ser desfeito', { 'a.txt': 'a\n', 'b.txt': 'b\n', 'c.txt': 'c\n' }, async (p, abrir) => {
  const s = await abrir()
  await s.editar('a.txt', 'A\n')
  await s.editar('novo.txt', 'n\n')
  await s.editar('c.txt', 'C\n')
  await s.comando(() => p.apagar('b.txt'))
  p.gravar('c.txt', 'C\nminha\n')
  await s.olhar()
  await s.apertar('recusar-tudo')
  assert.equal(p.ler('a.txt').toString(), 'A\n')
  assert.match(await s.texto(), /Recusar as mudanças de 4 arquivos\?.*1 arquivo com conflito ficará de fora/)
  await s.apertar('cancelar')
  assert.equal((await s.lista()).length, 4)
  await s.apertar('recusar-tudo')
  await s.apertar('confirmar-tudo')
  assert.equal(p.ler('a.txt').toString() + p.ler('b.txt') + p.ler('c.txt'), 'a\nb\nC\nminha\n')
  assert.equal(p.existe('novo.txt'), false)
  assert.deepEqual(await s.lista(), ['c.txt ⚠ conflito modificado +2 -1'])
  await s.apertar('desfazer')
  assert.equal(p.ler('a.txt').toString() + p.ler('novo.txt'), 'A\nn\n')
  assert.equal(p.existe('b.txt'), false)
  assert.equal((await s.lista()).length, 4)
  assert.equal(await s.temBotao('desfazer'), false)
})

caso('aceitar tudo e desfazer, também depois de reabrir o app', { 'a.txt': 'a\n' }, async (p, abrir) => {
  const s = await abrir()
  await s.editar('a.txt', 'A\n')
  await s.editar('b.txt', 'b\n')
  await s.apertar('aceitar-tudo')
  assert.deepEqual(await s.lista(), [])
  const t = await abrir()
  await t.apertar('desfazer')
  assert.deepEqual(await t.lista(), ['a.txt modificado +1 -1', 'b.txt novo +1 -0'])
  await t.recusar('a.txt')
  assert.equal(p.ler('a.txt').toString(), 'a\n')
})

caso('desfazer um aceite depois de nova edição junta as duas mudanças', { 'a.txt': 'v1\n' }, async (p, abrir) => {
  const s = await abrir()
  await s.editar('a.txt', 'v2\n')
  await s.aceitar('a.txt')
  await s.editar('a.txt', 'v3\n')
  await s.apertar('desfazer')
  assert.equal(await s.codigo(), '@@ -1,1 +1,1 @@\n-v1\n+v3\n')
})

caso('desfazer uma recusa não passa por cima de edição nova', { 'a.txt': 'v1\n' }, async (p, abrir) => {
  const s = await abrir()
  await s.editar('a.txt', 'v2\n')
  await s.recusar('a.txt')
  p.gravar('a.txt', 'minha\n')
  await s.apertar('desfazer')
  assert.equal(p.ler('a.txt').toString(), 'minha\n')
  assert.match(await s.texto(), /mudou depois da recusa/)
})

const VINTE = Array.from({ length: 20 }, (_, i) => `linha ${i + 1}`)
caso('comentário num trecho entra no rascunho do chat sem apagar o que estava lá', { 'a.txt': VINTE.join('\n') + '\n' }, async (p, abrir) => {
  const s = await abrir()
  await s.editar('a.txt', VINTE.join('\n').replace('linha 2\n', 'DOIS\n') + '\n')
  s.noDesktop()
  s.registro.chat = 'já escrito'
  await s.marcar(1, 2)
  await s.apertar('compor-comentario')
  await s.digitar('renomeie isto')
  await s.apertar('enviar')
  assert.equal(s.registro.chat, 'já escrito\n\nComentário da revisão em `a.txt` (linha 2):\n```diff\n-linha 2\n+DOIS\n```\nrenomeie isto')
  assert.equal((await s.nos()).some(n => n.tipo === 'Input'), false)
})

caso('comentário no arquivo inteiro; se o chat recusar, o campo continua aberto', {}, async (p, abrir) => {
  const s = await abrir()
  await s.editar('a.txt', 'x\n')
  s.noDesktop()
  await s.apertar('comentar')
  await s.digitar('use tabs')
  s.registro.chatFechado = true
  await s.apertar('enviar')
  assert.match(await s.texto(), /chat não aceitou/)
  s.registro.chatFechado = false
  await s.apertar('enviar')
  assert.equal(s.registro.chat, 'Comentário da revisão em `a.txt` (arquivo inteiro):\nuse tabs')
})

caso('pergunta à IA: envia o trecho, sem ferramentas, e mostra resposta ou erro', { 'a.txt': 'v1\n' }, async (p, abrir) => {
  const s = await abrir()
  await s.editar('a.txt', 'v2\n')
  s.noDesktop()
  await s.marcar(1, 1)
  await s.apertar('compor-pergunta')
  await s.digitar('por que mudou?')
  await s.apertar('enviar')
  assert.match(await s.texto(), /Resposta da IA/)
  assert.equal(s.registro.pedido.model, 'modelo-da-sessao')
  assert.equal(s.registro.pedido.tools, undefined)
  assert.match(s.registro.pedido.prompt, /<trecho_escolhido onde="linha 1">\n\+v2\n/)
  assert.equal(p.ler('a.txt').toString(), 'v2\n')
  await s.apertar('levar-1')
  assert.match(s.registro.chat, /> Resposta da IA/)
  s.registro.falhaIa = true
  await s.apertar('perguntar')
  await s.digitar('e agora?')
  await s.apertar('enviar')
  assert.match(await s.texto(), /sobrecarregada/)
})

caso('continuar a conversa: a IA recebe o que já foi dito', { 'a.txt': 'v1\n' }, async (p, abrir) => {
  const s = await abrir()
  await s.editar('a.txt', 'v2\n')
  s.noDesktop()
  const respostas = ['primeira resposta', undefined, 'terceira resposta']
  s.registro.ia = async () => { const text = respostas.shift(); return text ? { isAnswered: true, text } : { isAnswered: false, reason: 'api-error', status: 529, error: 'overloaded' } }
  await s.apertar('perguntar')
  await s.digitar('pergunta um')
  await s.apertar('enviar')
  assert.doesNotMatch(s.registro.pedido.prompt, /conversa_ate_aqui/)
  await s.apertar('continuar-1')
  assert.match(await s.texto(), /Escreva alguma coisa/)
  await s.digitar('pergunta dois')
  await s.apertar('continuar-1')
  assert.match(s.registro.pedido.prompt, /<pergunta>\npergunta um\n<\/pergunta>\n<resposta>\nprimeira resposta\n[^]*Nova pergunta, continuando a conversa[^]*: pergunta dois$/)
  assert.equal(s.registro.pedido.tools, undefined)
  assert.match(await s.texto(), /primeira resposta[^]*pergunta dois[^]*overloaded/)
  // Depois de um erro dá para seguir, e a troca que falhou não entra no histórico.
  await s.digitar('pergunta três')
  await s.apertar('continuar-1')
  assert.doesNotMatch(s.registro.pedido.prompt, /pergunta dois/)
  assert.match(await s.texto(), /terceira resposta/)
  await s.apertar('levar-1')
  assert.match(s.registro.chat, /Pergunta: pergunta um[^]*> primeira resposta[^]*Pergunta: pergunta três[^]*> terceira resposta/)
  assert.equal(p.ler('a.txt').toString(), 'v2\n')
})

caso('diff próprio: blocos cobrem todas as linhas e a escolha abre o campo no meio', {}, async (p, abrir) => {
  const s = await abrir()
  await s.editar('a.txt', Array.from({ length: 700 }, (_, i) => `l${i + 1}\n`).join(''))
  s.noDesktop()
  const cobre = async () => (await s.nos()).filter(n => n.tipo === 'Client').flatMap(n => n.props.props.linhas.map(l => l.d))
  const um = (n, m) => Array.from({ length: m - n + 1 }, (_, i) => n + i)
  assert.deepEqual(await cobre(), um(1, 300))
  await s.marcar(100, 120)
  assert.deepEqual(await cobre(), um(1, 300))
  const ordem = (await s.nos()).filter(n => n.tipo === 'Client' || n.props.key === 'compor-fechar').map(n => n.props.key)
  assert.deepEqual(ordem, ['diff-0', 'diff-80', 'compor-fechar', 'diff-121', 'diff-201', 'diff-281'])
  await s.apertar('parte-seguinte')
  assert.deepEqual(await cobre(), um(301, 600))
  assert.equal(await s.temBotao('compor-fechar'), false)
})

caso('botões em maiúsculas, com ícone; aceitar verde e recusar vermelho', {}, async (p, abrir) => {
  const s = await abrir()
  await s.editar('a.txt', 'x\n')
  s.noDesktop()
  const nos = await s.nos()
  for (const b of nos.filter(n => n.tipo === 'Button' && !n.props.key.startsWith('arquivo-'))) {
    assert.equal(b.props.label, b.props.label.toLocaleUpperCase('pt-BR'))
    assert.match(b.filhos[0].filhos[0].props.source, /^<svg /)
  }
  const cor = key => nos.find(n => n.props.key === key).filhos[0].props.backgroundColor
  assert.equal(cor('aceitar'), '#1f8a4c')
  assert.equal(cor('recusar'), '#c93a3a')
})
})
