// Kit oficial: eventos, contrato da API e cliques, com arquivos em memória.
import { expect, mock, test } from 'claude-code/testing'

const PAINEL = {
  plugin: 'revisor-de-codigo',
  component: 'Pane',
  requestId: 'revisor',
  props: { title: 'Revisão', isFocused: false, bodyColumns: 80, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
} as const

const limpo = (p: string) => p.replace(/\\/g, '/').replace(/^[A-Za-z]:(?=\/(work|dados))/, '')

function mundo(on: any, inicial: Record<string, string>, ides?: unknown[]) {
  const arquivos = new Map(Object.entries({ '/dados/chats/chat.json': '{"ativo":true}', ...inicial }).map(([p, t]) => [p, { bytes: new TextEncoder().encode(t), versao: 1 }]))
  let versao = 1
  const aberturas: string[] = []
  mock.clock(on)
  mock.env(on, { REVISOR_DADOS: '/dados' })
  on('session.id', () => ({ value: 'chat' }))
  on('session.root', () => ({ value: '/work' }))
  on('session.cwd', () => ({ value: '/work' }))
  on('session.start', () => ({ cwd: '/work' }))
  on('command.register', () => ({ value: { command: 'revisor' } }))
  on('ui.open', (_: any, e: any) => { aberturas.push(e.id); return { value: { isPlaced: true } } })
  on('ui.log', () => ({ value: undefined }))
  on('ui.toast', () => ({ value: undefined }))
  on('process.run', (_: any, e: any) => (ides && JSON.stringify(e).includes('REVISOR_IDES') ? { value: { exitCode: 0, stdout: JSON.stringify(ides), stderr: '' } } : { deny: 'sem processos no teste' }))
  let pedido = ''
  on('process.open', () => ({ value: { token: 'ajudante' } }))
  on('process.send', (_: any, e: any) => { pedido = e.text; return { value: undefined } })
  on('process.read', () => ({ value: { stream: 'stdout', text: `${JSON.stringify(pedido.startsWith('PROCURAR') ? { lista: ides ?? [] } : { escolheu: '' })}\n` } }))
  on('process.close', () => ({ value: undefined }))
  on('fs.exists', (_: any, e: any) => ({ value: arquivos.has(limpo(e.path)) }))
  on('fs.list', () => ({ value: [] }))
  on('fs.stat', (_: any, e: any) => {
    const a = arquivos.get(limpo(e.path))
    return a ? { value: { kind: 'file', size: a.bytes.length, mtimeMs: a.versao, isLink: false, version: a.versao } } : { deny: 'ENOENT' }
  })
  on('fs.read', (_: any, e: any) => {
    const a = arquivos.get(limpo(e.path))
    if (!a) return { deny: 'ENOENT' }
    const emBytes = (e.as ?? e.options?.as) === 'bytes'
    return { value: emBytes ? { base64: (a.bytes as any).toBase64() } : new TextDecoder().decode(a.bytes) }
  })
  on('fs.write', (_: any, e: any) => {
    const p = limpo(e.path)
    const cond = e.ifVersion ?? e.options?.ifVersion
    const atual = arquivos.get(p)?.versao ?? 0
    if (cond !== undefined && cond !== atual) return { value: { isSet: false, version: atual } }
    const dado = e.data ?? e.content ?? e.text
    const bytes = e.base64 ?? dado?.base64
    arquivos.set(p, { bytes: bytes !== undefined ? (Uint8Array as any).fromBase64(bytes) : new TextEncoder().encode(dado), versao: ++versao })
    return { value: { isSet: true, version: versao } }
  })
  on('fs.remove', (_: any, e: any) => ({ value: { isDeleted: arquivos.delete(limpo(e.path)), version: 0 } }))
  // A ferramenta Edit/Write de mentira grava o que o teste mandou.
  on('tool.run', (_: any, e: any) => {
    arquivos.set(limpo(e.file_path), { bytes: new TextEncoder().encode(e.content), versao: ++versao })
    return { result: 'ok' }
  })
  return {
    aberturas,
    ler: (p: string) => { const a = arquivos.get(p); return a && new TextDecoder().decode(a.bytes) },
    gravar: (p: string, t: string) => arquivos.set(p, { bytes: new TextEncoder().encode(t), versao: ++versao }),
  }
}

const escrever = ($: any, file_path: string, content: string) => $.tool.run({ tool: 'Write', tool_use_id: 't', file_path, content })

for (const surface of ['desktop', 'terminal'] as const) {
  test(`${surface}: mostra o diff, recusa um arquivo e aceita outro`, async ($, on) => {
    const m = mundo(on, { '/work/a.txt': 'um\r\ndois\r\n' })
    await escrever($, '/work/a.txt', 'um\r\nDOIS\r\n')
    await escrever($, '/work/b.txt', 'novo\n')
    expect(m.aberturas).toEqual(['revisor'])

    const ui = await $.ui.mount({ ...PAINEL, surface } as any)
    expect(await ui.find({ type: 'Text', text: '2 arquivos pendentes' })).toBeDefined()
    if (surface === 'terminal') {
      const codigo = await ui.find({ type: 'Code' })
      expect((codigo?.props as any).source).toBe('@@ -1,2 +1,2 @@\n um\n-dois\n+DOIS\n')
    } else {
      const linhas = (await ui.find({ type: 'Client' }))?.props as any
      expect(linhas.props.linhas.map((l: any) => l.t + l.x)).toEqual([' um', '-dois', '+DOIS'])
    }

    await ui.press({ key: 'recusar' })
    expect(m.ler('/work/a.txt')).toBe('um\r\ndois\r\n')
    expect(await ui.find({ type: 'Text', text: '1 arquivo pendente' })).toBeDefined()
    await ui.press({ key: 'aceitar' })
    expect(m.ler('/work/b.txt')).toBe('novo\n')
    expect(await ui.find({ type: 'Text', text: 'Nenhuma mudança pendente' })).toBeDefined()
    await ui.unmount()
  })
}

for (const surface of ['desktop', 'terminal'] as const) {
  test(`${surface}: escolher a IDE do ao vivo, com lista cheia e nota de cada uma`, async ($, on) => {
    const ides = Array.from({ length: 15 }, (_, i) => ({ id: `ide-${i}`, nome: `Editor ${i}`, exe: `C:\\e${i}\\e.exe`, modo: i < 8 ? 'extensao' : 'arquivo', aberta: i % 2 === 0, adicionada: i === 3 }))
    const m = mundo(on, { '/dados/ides.json': JSON.stringify({ adicionadas: [], escolhida: ides[1] }), '/dados/chats/chat.json': '{"ativo":true,"aoVivo":true}' }, ides)
    const ui: any = await $.ui.mount({ ...PAINEL, surface } as any)
    await ui.press({ key: 'configurar' })
    expect(await ui.find({ type: 'Text', text: 'IDE: Editor 1' })).toBeDefined()
    await ui.press({ key: 'buscar-ides' })
    for (const i of ides) expect(await ui.find({ key: `ide-${i.id}` })).toMatchObject({ props: { label: i.nome.toUpperCase() } })
    expect(await ui.find({ key: 'tirar-ide-3' })).toBeDefined()
    expect(await ui.find({ key: 'adicionar-ide' })).toBeDefined()
    await ui.press({ key: 'adicionar-ide' })
    expect(await ui.find({ key: 'ide-ide-9' })).toBeDefined()
    await ui.press({ key: 'ide-ide-9' })
    expect(JSON.parse(m.ler('/dados/ides.json')!).escolhida.id).toBe('ide-9')
    expect(await ui.find({ type: 'Text', text: 'IDE: Editor 9' })).toBeDefined()
    await ui.press({ key: 'ao-vivo' })
    expect(m.ler('/dados/chats/chat.json')).toBe('{"ativo":true,"aoVivo":false}')
    await ui.unmount()
  })
}

test('conflito: recusar não apaga a edição do usuário', async ($, on) => {
  const m = mundo(on, { '/work/a.txt': 'v1\n' })
  await escrever($, '/work/a.txt', 'claude\n')
  const ui = await $.ui.mount({ ...PAINEL, surface: 'desktop' } as any)
  m.gravar('/work/a.txt', 'claude\nminha\n')
  await ui.press({ key: 'recusar' })
  expect(m.ler('/work/a.txt')).toBe('claude\nminha\n')
  expect(await ui.find({ type: 'Text', text: /^Sem alteração: .*conflito/ })).toBeDefined()
  expect(await ui.find({ key: 'restaurar' })).toBeDefined()
  await ui.unmount()
})

test('/revisor abre o painel e informa as pendências', async ($, on) => {
  const m = mundo(on, {})
  await escrever($, '/work/a.txt', 'x\n')
  const r = await $.command.run({ command: 'revisor', args: '' })
  expect(r.text).toBe('Mudanças pendentes: 1.')
  expect(m.aberturas.length).toBe(2)
})

test('diff próprio: clicar, arrastar e comentar pelo mouse e teclado', async ($, on) => {
  const m = mundo(on, {})
  const chat: any[] = []
  on('prompt.read', () => ({ value: { text: '', cursor: 0 } }))
  on('prompt.fill', (_: any, e: any) => { chat.push(e); return { isFilled: true, text: e.text, cursor: 0 } })
  await escrever($, '/work/a.ts', 'const a = 1 // um\n\tconst b = "dois"\nc\nd\n')
  const ui: any = await $.ui.mount({ ...PAINEL, surface: 'desktop' } as any)
  const desenho = JSON.stringify(await ui.drawn({ in: 'diff-0' }))
  expect(desenho).toContain('diffAdded')
  expect(desenho).toContain('"dois\\"')
  await ui.pointer({ type: 'down', x: 1, y: 1, button: 'left', in: 'diff-0' })
  await ui.pointer({ type: 'move', x: 1, y: 2, button: 'left', in: 'diff-0' })
  await ui.pointer({ type: 'up', x: 1, y: 2, button: 'left', in: 'diff-0' })
  expect(await ui.find({ type: 'Text', text: 'a.ts · linhas 2–3' })).toBeDefined()
  await ui.press({ key: 'compor-comentario' })
  const campo = await ui.find({ type: 'Input' })
  await ui.input({ key: campo.key ?? campo.props.key, text: 'troque o nome' })
  expect(chat).toHaveLength(1)
  expect(chat[0].text).toContain('```diff\n+    const b = "dois"\n+c\n```\ntroque o nome')
  expect(chat[0].mode).toBe('append')
  // Clicar duas vezes na mesma linha escolhe e desfaz a escolha.
  for (const esperado of [true, false]) {
    await ui.pointer({ type: 'down', x: 1, y: 0, button: 'left', in: 'diff-0' })
    await ui.pointer({ type: 'up', x: 1, y: 0, button: 'left', in: 'diff-0' })
    expect((await ui.find({ key: 'compor-fechar' })) !== undefined).toBe(esperado)
  }
  await ui.press({ key: 'quebrar' })
  expect(await ui.find({ key: 'quebrar' })).toMatchObject({ props: { label: 'NÃO QUEBRAR LINHAS' } })
  await ui.press({ key: 'ampliar' })
  // O projeto de mentira não está no Windows; o painel tem de dizer isso.
  expect((await ui.find({ type: 'Text', text: /só funciona no Windows/ })) !== undefined).toBe(true)
  await ui.unmount()
})

test('recusar tudo com confirmação e desfazer, no motor oficial', async ($, on) => {
  const m = mundo(on, { '/work/a.txt': 'v1\n' })
  await escrever($, '/work/a.txt', 'v2\n')
  await escrever($, '/work/b.txt', 'b\n')
  const ui: any = await $.ui.mount({ ...PAINEL, surface: 'desktop' } as any)
  await ui.press({ key: 'recusar-tudo' })
  expect(m.ler('/work/a.txt')).toBe('v2\n')
  await ui.press({ key: 'confirmar-tudo' })
  expect(m.ler('/work/a.txt')).toBe('v1\n')
  expect(m.ler('/work/b.txt')).toBeUndefined()
  await ui.press({ key: 'desfazer' })
  expect(m.ler('/work/a.txt')).toBe('v2\n')
  expect(m.ler('/work/b.txt')).toBe('b\n')
  await ui.unmount()
})

test('código pesado cabe nos limites de desenho, com e sem quebra', async ($, on) => {
  mundo(on, {})
  const cheia = 'const a = "x", b = 1, c = null, d = "y"; '
  await escrever($, '/work/a.ts', (cheia.repeat(1) + '\n').repeat(400) + (cheia.repeat(48) + '\n').repeat(60))
  const ui: any = await $.ui.mount({ ...PAINEL, surface: 'desktop' } as any)
  for (let parte = 0; parte < 4; parte++) {
    for (let vez = 0; vez < 2; vez++) {
      const blocos = await ui.findAll({ type: 'Client' })
      expect(blocos.length).toBeGreaterThan(0)
      for (const b of blocos) expect(JSON.stringify(await ui.drawn({ in: b.key ?? b.props.key })).length).toBeLessThan(100000)
      await ui.press({ key: 'quebrar' })
    }
    if (await ui.find({ key: 'parte-seguinte' })) await ui.press({ key: 'parte-seguinte' })
  }
  expect(await ui.find({ type: 'Code' })).toBeUndefined()
  await ui.unmount()
})

test('blocos: aceitar um e recusar outro pelos botões, no motor oficial', async ($, on) => {
  const antes = Array.from({ length: 20 }, (_, i) => `l${i + 1}\r\n`).join('')
  const m = mundo(on, { '/work/a.txt': antes })
  await escrever($, '/work/a.txt', antes.replace('l3\r', 'TRES\r').replace('l15\r', 'QUINZE\r'))
  const ui: any = await $.ui.mount({ ...PAINEL, surface: 'desktop' } as any)
  expect(await ui.find({ key: 'aceitar-bloco-2' })).toBeDefined()
  await ui.press({ key: 'recusar-bloco-2' })
  expect(m.ler('/work/a.txt')).toBe(antes.replace('l3\r', 'TRES\r'))
  await ui.press({ key: 'desfazer' })
  await ui.press({ key: 'aceitar-bloco-1' })
  await ui.press({ key: 'recusar' })
  expect(m.ler('/work/a.txt')).toBe(antes.replace('l3\r', 'TRES\r'))
  await ui.unmount()
})

test('cem blocos e 26 arquivos cabem no painel, com todos os botões', async ($, on) => {
  const linha = 'const valor = "texto comprido para encher o painel", outro = 12345'
  const texto = (x: string) => Array.from({ length: 400 }, (_, i) => (i % 4 ? linha : `${x}${i}`) + '\n').join('')
  mundo(on, { '/work/a.ts': texto('a') })
  await escrever($, '/work/a.ts', texto('b'))
  for (let i = 0; i < 25; i++) await escrever($, `/work/pasta-comprida/arquivo-de-exemplo-${i}.txt`, 'x\n')
  const ui: any = await $.ui.mount({ ...PAINEL, surface: 'desktop' } as any)
  let vistos = 0
  let paginas = 1
  for (;;) {
    const botoes = (await ui.findAll({ type: 'Button' })).map((b: any) => b.key ?? b.props.key)
    vistos += botoes.filter((k: string) => k?.startsWith('recusar-bloco-')).length
    if (!(await ui.find({ key: 'parte-seguinte' }))) break
    await ui.press({ key: 'parte-seguinte' })
    paginas++
  }
  expect(paginas).toBeGreaterThan(3)
  expect(vistos).toBeGreaterThanOrEqual(100)
  await ui.unmount()
})

test('analisar: pedido sem ferramentas, lista de problemas e ida até a linha', async ($, on) => {
  const m = mundo(on, { '/work/a.js': 'const a = 1\n' })
  const pedidos: any[] = []
  const rolagens: any[] = []
  on('session.model', () => ({ value: 'claude-teste' }))
  on('ui.scroll', (_: any, e: any) => { rolagens.push(e); return {} })
  on('model.complete', (_: any, e: any) => {
    pedidos.push(e)
    const problema = { gravidade: 'alta', tipo: 'bug', arquivo: 'a.js', linha: 2, problema: 'divide por zero '.repeat(100), sugestao: 'confira antes '.repeat(100) }
    return { value: { isAnswered: true, text: JSON.stringify({ problemas: Array(7).fill(problema) }), usage: { input_tokens: 1, output_tokens: 1 } } }
  })
  const linha = 'const valor = "texto comprido para encher o painel", outro = 12345\n'
  await escrever($, '/work/a.js', 'const a = 1\nconst b = a / 0\n' + linha.repeat(500))
  const antes = m.ler('/work/a.js')
  const ui: any = await $.ui.mount({ ...PAINEL, surface: 'desktop' } as any)
  await ui.press({ key: 'analisar' })
  expect(pedidos).toHaveLength(1)
  expect(pedidos[0].tools).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: 'Análise: 7 problemas' })).toBeDefined()
  expect(await ui.findAll({ type: 'Button', text: 'VER NO DIFF' })).toHaveLength(5)
  await ui.press({ key: 'ver-problema-1' })
  expect(await ui.find({ type: 'Text', text: 'a.js · linha 2' })).toBeDefined()
  expect(m.ler('/work/a.js')).toBe(antes)
  await ui.unmount()
})

test('perguntar à IA: o painel continua desenhado em cada passo', async ($, on) => {
  const m = mundo(on, {})
  let soltar: any
  let chamou: any
  let resposta: any
  on('session.model', () => ({ value: 'claude-teste' }))
  on('model.complete', () => new Promise(r => { soltar = () => r({ value: resposta }); chamou() }))
  const conteudo = 'const valor = "texto comprido para encher o painel", outro = 12345\n'.repeat(500)
  await escrever($, '/work/a.js', conteudo)
  const ui: any = await $.ui.mount({ ...PAINEL, surface: 'desktop' } as any)
  const uso = { input_tokens: 1, output_tokens: 1 }
  for (const [r, esperado] of [
    [{ isAnswered: true, text: 'Olá\r\n\n- **um** `x`\n\n```js\nconst a = 1\n```\n\u001b[1m| a | b |\n|---|---|\n| 1 | 2 |\n' + 'texto longo '.repeat(3000), usage: uso }, 'LEVAR PARA O CHAT'],
    [{ isAnswered: true, text: '', usage: uso }, 'FECHAR'],
    [{ isAnswered: false, reason: 'api-error', status: 529, error: 'overloaded', usage: uso }, 'FECHAR'],
  ] as const) {
    resposta = r
    const chamada = new Promise(r => { chamou = r })
    await ui.press({ key: 'perguntar' })
    const campo = await ui.find({ type: 'Input' })
    const fim = ui.input({ key: campo.key ?? campo.props.key, text: 'o que faz?' })
    await chamada
    expect(await ui.find({ type: 'Text', text: 'Pensando…' })).toBeDefined()
    soltar()
    await fim
    expect(await ui.find({ type: 'Button', text: esperado })).toBeDefined()
    expect(await ui.find({ key: 'aceitar' })).toBeDefined()
  }
  expect(m.ler('/work/a.js')).toBe(conteudo)
  await ui.unmount()
})

test('pior caso: diff cheio de blocos, duas respostas longas e análise cabem juntos', async ($, on) => {
  const linha = 'const v = "a", b = 1, c = null, d = "texto comprido"; '.repeat(3)
  const texto = (x: string) => Array.from({ length: 400 }, (_, i) => (i % 4 ? linha : `${x}${i}`) + '\n').join('')
  mundo(on, { '/work/a.ts': texto('a') })
  on('session.model', () => ({ value: 'claude-teste' }))
  const uso = { input_tokens: 1, output_tokens: 1 }
  const problema = { gravidade: 'alta', tipo: 'bug', arquivo: 'a.ts', linha: 1, problema: 'x "y" '.repeat(400), sugestao: 'z "w" '.repeat(400) }
  on('model.complete', (_: any, e: any) => ({ value: { isAnswered: true, usage: uso,
    text: e.schema ? JSON.stringify({ problemas: Array(9).fill(problema) }) : 'linha "citada"\n'.repeat(2000) } }))
  await escrever($, '/work/a.ts', texto('b'))
  for (let i = 0; i < 20; i++) await escrever($, `/work/pasta/arquivo-${i}.txt`, 'x\n')
  const ui: any = await $.ui.mount({ ...PAINEL, surface: 'desktop' } as any)
  for (let i = 0; i < 2; i++) {
    await ui.press({ key: 'perguntar' })
    const campo = await ui.find({ type: 'Input' })
    await ui.input({ key: campo.key ?? campo.props.key, text: 'p'.repeat(500) })
  }
  for (const vez of [1, 2, 3]) await ui.input({ key: `continuar-texto-1-${vez}`, text: 'e depois?' })
  expect(await ui.find({ type: 'Text', text: /3 perguntas anteriores não aparecem/ })).toBeDefined()
  await ui.press({ key: 'analisar' })
  expect(await ui.findAll({ type: 'Markdown' })).toHaveLength(2)
  expect(await ui.findAll({ type: 'Button', text: 'VER NO DIFF' })).toHaveLength(5)
  expect(await ui.find({ key: 'recusar-bloco-1' })).toBeDefined()
  await ui.press({ key: 'parte-seguinte' })
  expect(await ui.find({ key: 'parte-anterior' })).toBeDefined()
  await ui.unmount()
})

for (const surface of ['desktop', 'terminal'] as const) {
  test(`${surface}: chat novo abre na configuração, e ativar leva à revisão`, async ($, on) => {
    const m = mundo(on, { '/dados/chats/chat.json': '' })
    await escrever($, '/work/a.txt', 'x\n')
    expect(m.aberturas).toEqual([])
    const r = await $.command.run({ command: 'revisor', args: '' })
    expect(r.text).toContain('desativado neste chat')
    const ui: any = await $.ui.mount({ ...PAINEL, surface } as any)
    expect(await ui.find({ type: 'Text', text: 'Tela inicial' })).toBeDefined()
    expect(await ui.find({ key: 'ao-vivo' })).toBeUndefined()
    await ui.press({ key: 'ativar' })
    expect(m.ler('/dados/chats/chat.json')).toBe('{"ativo":true,"aoVivo":false}')
    expect(await ui.find({ key: 'ao-vivo' })).toMatchObject({ props: { label: 'DESATIVADO' } })
    await escrever($, '/work/b.txt', 'y\n')
    expect(await ui.find({ type: 'Text', text: '1 arquivo pendente' })).toBeDefined()
    // Com um arquivo só não há para onde ir.
    expect(await ui.find({ key: 'proxima' })).toBeUndefined()
    await escrever($, '/work/c.txt', 'z\n')
    expect(await ui.find({ type: 'Text', text: 'Arquivo 1 de 2' })).toBeDefined()
    expect(await ui.find({ key: 'anterior' })).toMatchObject({ props: { label: 'ARQUIVO ANTERIOR' } })
    expect(await ui.find({ key: 'proxima' })).toMatchObject({ props: { label: 'PRÓXIMO ARQUIVO' } })
    expect(await ui.find({ key: 'configurar' })).toMatchObject({ props: { label: 'VOLTAR À TELA INICIAL' } })
    await ui.press({ key: 'configurar' })
    expect(await ui.find({ key: 'ir-revisao' })).toBeDefined()
    await ui.unmount()
  })
}
