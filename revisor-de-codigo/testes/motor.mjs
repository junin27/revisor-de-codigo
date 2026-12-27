// Motor de mentira com disco e git de verdade: carrega o mod real e dispara
// os eventos como o Claude Code faria. Cada sessão é uma cópia nova do mod.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

Uint8Array.fromBase64 ??= t => new Uint8Array(Buffer.from(t, 'base64'))
Uint8Array.prototype.toBase64 ??= function () { return Buffer.from(this).toString('base64') }
globalThis.h = (tipo, props, ...filhos) => ({ tipo, props: props ?? {}, filhos: filhos.flat(9).filter(f => f || f === 0) })

export const VSCODE = { id: 'code', nome: 'Visual Studio Code', exe: 'C:\\Windows\\notepad.exe', modo: 'extensao', aberta: false, adicionada: false, dados: '.vscode', comando: 'C:\\nada\\code.cmd' }

let copia = 0
// A pasta temporária padrão do Windows costuma estar no disco mais rápido.
const temporaria = process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Temp') : os.tmpdir()
const pastaHooks = path.resolve(import.meta.dirname, '../hooks')

export function projeto(arquivos = {}) {
  const base = fs.mkdtempSync(path.join(temporaria, 'revisor-'))
  const raiz = path.join(base, 'projeto')
  fs.mkdirSync(raiz)
  for (const [nome, dados] of Object.entries(arquivos)) {
    fs.mkdirSync(path.dirname(path.join(raiz, nome)), { recursive: true })
    fs.writeFileSync(path.join(raiz, nome), dados)
  }
  return {
    base, raiz, dados: path.join(base, 'dados'),
    p: n => path.join(raiz, n),
    ler: n => fs.readFileSync(path.join(raiz, n)),
    existe: n => fs.existsSync(path.join(raiz, n)),
    gravar: (n, d) => { fs.mkdirSync(path.dirname(path.join(raiz, n)), { recursive: true }); fs.writeFileSync(path.join(raiz, n), d) },
    apagar: n => fs.rmSync(path.join(raiz, n)),
    sessoes: [],
    limpar() { this.sessoes.forEach(s => s.fechar()); fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) },
  }
}

/** `config` é a escolha já gravada para o chat; null abre um chat novo, com tudo desligado. */
export async function sessao(proj, { chat = 'chat', config = { ativo: true } } = {}) {
  const escolha = path.join(proj.dados, 'chats', `${chat}.json`)
  if (config && !fs.existsSync(escolha)) {
    fs.mkdirSync(path.dirname(escolha), { recursive: true })
    fs.writeFileSync(escolha, JSON.stringify(config))
  }
  // Uma pasta por sessão: variáveis do módulo começam do zero, como ao reabrir o app.
  const destino = path.join(proj.base, `mod-${++copia}`)
  fs.cpSync(pastaHooks, destino, { recursive: true })
  const { register } = await import(`file://${destino.replaceAll('\\', '/')}/register.ts`)
  const hooks = []
  const registro = { aberturas: 0, registros: [], processos: [], relogios: [], buscas: [], comandos: [], filhos: [], ide: [], chat: '' }
  const versao = s => Math.trunc(s.mtimeMs * 1000) * 7 + s.size + 1
  const condicional = (p, ifVersion) => {
    const atual = fs.existsSync(p) ? versao(fs.statSync(p)) : 0
    return ifVersion === undefined || atual === ifVersion
  }
  let placement = 'dock'
  const $ = {
    plugin: { name: 'revisor-de-codigo', root: path.resolve(pastaHooks, '..').replaceAll('\\', '/') },
    http: { fetch: async url => { registro.buscas.push(url); if (proj.api && url.includes('api.github.com')) return proj.api; if (proj.github === undefined) throw new Error('sem internet no teste'); return { ok: true, status: 200, headers: {}, text: proj.github } } },
    prompt: {
      read: async () => ({ text: registro.chat, cursor: 0 }),
      fill: async o => { if (registro.chatFechado) return { isFilled: false }; registro.chat += o.text; return { isFilled: true } },
    },
    model: { complete: async (p, o) => { registro.pedido = p; if (registro.ia) return registro.ia(p, o); return registro.falhaIa ? { isAnswered: false, reason: 'api-error', status: 529, error: 'sobrecarregada' } : { isAnswered: true, text: 'Resposta da IA' } } },
    session: { id: async () => chat, model: async () => 'modelo-da-sessao', root: async () => proj.raiz, cwd: async () => proj.raiz },
    env: { get: async n => (n === 'REVISOR_DADOS' ? proj.dados : process.env[n]) },
    clock: { now: async () => Date.now(), sleep: ms => new Promise(r => { const t = setTimeout(r, ms); if (ms >= 8000) t.unref() }), every: (ms, fn) => { const t = setInterval(fn, ms); t.unref(); registro.relogios.push(t); return () => clearInterval(t) } },
    command: { register: async () => ({}), run: async o => { registro.comandos.push(o.command); return { text: '' } } },
    ui: {
      invalidate() {}, scroll: async o => { registro.rolou = o; return {} }, toast: t => registro.registros.push(t), log: t => registro.registros.push(t),
      open: async o => { registro.aberturas++; registro.abertura = o; return { isPlaced: true } },
      resolve: e => Object.fromEntries(['Box', 'Text', 'Button', 'Code', 'Input', 'Markdown', ...(e.surface === 'desktop' ? ['Svg', 'Client'] : [])].map(n => [n, n])),
    },
    fs: {
      exists: async p => fs.existsSync(p),
      stat: async p => { const s = fs.statSync(p); return { kind: s.isFile() ? 'file' : s.isDirectory() ? 'dir' : 'other', size: s.size, mtimeMs: s.mtimeMs, isLink: false, version: versao(s) } },
      read: async (p, o) => {
        const dados = fs.readFileSync(p).subarray(o?.offset ?? 0, o?.length === undefined ? undefined : (o.offset ?? 0) + o.length)
        if (dados.length > 4 * 1024 * 1024) throw new Error('acima de 4 MiB')
        return o?.as === 'bytes' ? { base64: dados.toString('base64') } : dados.toString('utf8')
      },
      write: async (p, d, o) => {
        if (!condicional(p, o?.ifVersion)) return { isSet: false }
        fs.mkdirSync(path.dirname(p), { recursive: true })
        fs.writeFileSync(p, typeof d === 'string' ? d : Buffer.from(d.base64, 'base64'))
        return { isSet: true, version: versao(fs.statSync(p)) }
      },
      remove: async (p, o) => {
        if (!condicional(p, o?.ifVersion)) return { isDeleted: false }
        fs.unlinkSync(p)
        return { isDeleted: true }
      },
      copy: async (a, b) => {
        fs.mkdirSync(path.dirname(b), { recursive: true })
        fs.copyFileSync(a, b)
        const s = fs.statSync(a)
        fs.utimesSync(b, s.atime, s.mtime)
      },
      list: async p => fs.readdirSync(p, { withFileTypes: true }).map(d => { const s = fs.statSync(path.join(p, d.name)); return { name: d.name, kind: d.isFile() ? 'file' : 'dir', size: s.size, mtimeMs: s.mtimeMs, isLink: false } }),
    },
    process: {
      hookEnv: async () => ({}),
      open: async ({ argv, cwd }) => {
        const pedacos = [], espera = []
        const dar = p => { const e = espera.shift(); e ? e(p) : pedacos.push(p) }
        const token = { pedacos, espera }
        if (proj.idesReais) {
          const f = spawn(argv[0], argv.slice(1), { cwd, env: { ...process.env, REVISOR_ESCOLHIDO: path.join(proj.base, 'escolhido') } })
          registro.filhos.push(f)
          f.stdout.setEncoding('utf8').on('data', text => dar({ stream: 'stdout', text }))
          f.stderr.setEncoding('utf8').on('data', text => dar({ stream: 'stderr', text }))
          f.on('close', code => dar({ exit: { code, signal: null } }))
          Object.assign(token, { enviar: t => f.stdin.write(t), fechar: () => f.kill() })
        } else Object.assign(token, { fechar: () => dar({ exit: { code: 0, signal: null } }), enviar: t => { if (t.startsWith('PROCURAR')) dar({ stream: 'stdout', text: `${JSON.stringify({ lista: proj.ides ?? [VSCODE] })}\n` }) } })
        return { token }
      },
      send: async ({ token, text }) => { token.enviar(text) },
      read: ({ token }) => (token.pedacos.length ? Promise.resolve(token.pedacos.shift()) : new Promise(ok => token.espera.push(ok))),
      close: async ({ token }) => { token.fechar() },
      spawn: async function* ({ argv, cwd, env }) {
        const f = spawn(argv[0], argv.slice(1), { cwd: cwd ?? proj.raiz, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] })
        registro.filhos.push(f)
        f.stderr.resume()
        try { for await (const d of f.stdout) yield { stream: 'stdout', text: d.toString() } } finally { f.kill() }
        return { code: f.exitCode, signal: null }
      },
      run: async (argv, init = {}) => {
        registro.processos.push(argv)
        if (init.env?.REVISOR_PAGINA) registro.env = init.env
        if (proj.claude && init.env?.REVISOR_ARGUMENTOS) return proj.claude(init.env.REVISOR_ARGUMENTOS)
        // Sem isto, cada teste procuraria as IDEs de verdade desta máquina.
        if (init.env?.REVISOR_IDES !== undefined && !proj.idesReais) return { exitCode: 0, stdout: JSON.stringify(proj.ides ?? [VSCODE]), stderr: '' }
        if (proj.semGit) throw new Error('spawn git ENOENT')
        const inicio = Date.now()
        const r = await new Promise((ok, erro) => {
          const f = spawn(argv[0], argv.slice(1), { cwd: init.cwd ?? proj.raiz, env: { ...process.env, ...init.env } })
          registro.filhos.push(f)
          let stdout = '', stderr = ''
          f.stdout.setEncoding('utf8').on('data', d => { stdout += d })
          f.stderr.setEncoding('utf8').on('data', d => { stderr += d })
          f.on('error', erro).on('close', status => { if (init.env?.REVISOR_ARQUIVO !== undefined) registro.ide.push(stdout.trim()); ok({ status, stdout, stderr }) })
          f.stdin.end(init.stdin ?? '')
        })
        if (process.env.VER_GIT) console.error(Date.now() - inicio, argv.slice(argv[1] === 'init' ? 1 : 15).join(' ').slice(0, 60), r.status, r.stderr.slice(0, 200))
        return { exitCode: r.status, stdout: r.stdout, stderr: r.stderr }
      },
    },
  }
  register((evento, a, b) => hooks.push({ evento, filtro: b ? a : {}, fn: b ?? a }))
  const disparar = (evento, e, base = async () => ({})) => {
    const h = hooks.find(x => x.evento === evento && Object.entries(x.filtro).every(([k, v]) => e[k] === v))
    return h.fn($, e, base)
  }
  await disparar('session.start', { cwd: proj.raiz })

  let surface = 'terminal'
  const tela = () => disparar('ui.render', { component: 'Pane', requestId: 'revisor', surface, props: { placement, bodyColumns: 80 } })
  const nos = (n, saida = []) => { if (n && typeof n === 'object') { saida.push(n); n.filhos.forEach(f => nos(f, saida)) } return saida }
  const s = {
    registro,
    /** Como fechar o app: param os relógios e os programas que ele abriu. */
    fechar: () => {
      registro.relogios.forEach(clearInterval)
      return Promise.all(registro.filhos.map(f => f.exitCode !== null || f.signalCode ? undefined : new Promise(ok => { f.on('exit', ok); f.kill() })))
    },
    noDesktop: () => { surface = 'desktop' },
    nos: async () => nos(await tela()),
    marcar: (de, ate) => disparar('ui.message', { component: 'Pane', requestId: 'revisor', data: { de, ate } }),
    async digitar(texto) { const i = nos(await tela()).find(n => n.tipo === 'Input'); i.props.onInput(texto) },
    async temBotao(key) { return nos(await tela()).some(n => n.props.key === key) },
    claude: (tool, args, efeito) => disparar('tool.run', { tool, ...args }, async () => { await efeito(); return { result: 'ok' } }),
    editar: (nome, dados) => s.claude('Edit', { file_path: proj.p(nome) }, () => proj.gravar(nome, dados)),
    comando: (efeito, args = {}) => s.claude('Bash', { command: 'x', ...args }, efeito),
    async texto() { return nos(await tela()).flatMap(n => [...n.filhos.filter(f => typeof f === 'string'), n.props.label, n.props.source, n.tipo === 'Markdown' && n.props.text]).filter(Boolean).join('\n') },
    async codigo() { return nos(await tela()).find(n => n.tipo === 'Code')?.props.source },
    async lista() {
      const linhas = nos(await tela()).filter(n => n.filhos.some(f => f?.filhos?.some(g => g?.props?.key?.startsWith('arquivo-'))))
      return linhas.map(l => [nos(l).find(n => n.tipo === 'Button').props.label.replace('▸ ', ''), ...nos(l).filter(n => n.tipo === 'Text').map(n => n.filhos[0])].join(' '))
    },
    /** AMPLIAR pode terminar depois do clique; devolve o endereço da janela. */
    async ampliar() {
      await s.apertar('ampliar')
      for (let i = 0; i < 300 && (await s.texto()).includes('Abrindo a janela'); i++) await new Promise(r => setTimeout(r, 100))
      return registro.env.REVISOR_PAGINA
    },
    async apertar(key) { const b = nos(await tela()).find(n => n.props.key === key); if (!b) throw new Error(`sem botão ${key}`); await b.props.onPress() },
    /** Liga ou desliga pela configuração e volta; devolve o que a tela disse. */
    async aoVivo(ide = 'code') {
      await s.apertar('configurar'); await s.apertar('ao-vivo')
      if (await s.temBotao(`ide-${ide}`)) await s.apertar(`ide-${ide}`)
      // Abrir a IDE pode terminar depois do clique.
      for (let i = 0; i < 700 && (await s.texto()).includes('Abrindo o '); i++) await new Promise(r => setTimeout(r, 100))
      const disse = await s.texto()
      await s.apertar('ir-revisao')
      return disse
    },
    async escolher(nome) { const b = nos(await tela()).find(n => n.props.key?.startsWith('arquivo-') && n.props.label.replace('▸ ', '') === nome); if (!b) throw new Error(`sem arquivo ${nome}`); await b.props.onPress() },
    async olhar() { await disparar('command.run', { command: 'revisor' }) },
    async aceitar(nome) { await s.escolher(nome); await s.apertar('aceitar') },
    async recusar(nome) { await s.escolher(nome); await s.apertar('recusar') },
  }
  proj.sessoes?.push(s)
  // Espera o início em segundo plano (primeira foto).
  await s.comando(() => {})
  return s
}
