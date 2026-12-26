// Ponta a ponta: mod + extensão no VS Code instalado (ou em CODE_EXE), com perfil próprio. Abre uma janela por alguns segundos.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { projeto, sessao, VSCODE } from '../../revisor-de-codigo/testes/motor.mjs'

process.env.REVISOR_SIMULAR = '1'
const code = process.env.CODE_EXE ?? path.join(process.env.LOCALAPPDATA, 'Programs/Microsoft VS Code/Code.exe')
const aqui = path.resolve(import.meta.dirname, '..')
const base = 'const linhas = [\n' + Array.from({ length: 80 }, (_, i) => `  ${i},\n`).join('') + ']\r\n'.replace('\r', '')
const p = projeto({ 'antigo.js': base, 'sai.txt': 'tchau\n' })
const { applicationName } = JSON.parse(fs.readFileSync(path.join(path.dirname(code), 'resources/app/product.json'), 'utf8'))
p.ides = [{ ...VSCODE, id: applicationName, exe: code }]
const dorme = ms => new Promise(r => setTimeout(r, ms))
const log = path.join(p.base, 'log')
const s = await sessao(p); s.noDesktop()
await s.editar('primeiro.txt', 'x\n')
const env = { ...process.env, REVISOR_DADOS: p.dados, AO_VIVO_LOG: log }
delete env.ELECTRON_RUN_AS_NODE
for (const k in env) if (k.startsWith('VSCODE_')) delete env[k]
const porta = await new Promise(ok => { const x = net.createServer().listen(0, '127.0.0.1', () => { const { port } = x.address(); x.close(() => ok(port)) }) })

/** A página fica num quadro dentro de outro: procura em todos os alvos e contextos. */
async function paginaDaRevisao(porta) {
  const vistos = []
  for (let t = 0; t < 60; t++, await dorme(250)) {
    const alvos = await (await fetch(`http://127.0.0.1:${porta}/json`)).json()
    for (const alvo of alvos.filter(a => a.type === 'iframe' || /webview/.test(a.url))) {
      const ws = new WebSocket(alvo.webSocketDebuggerUrl)
      await new Promise(r => { ws.onopen = r })
      let n = 0
      const espera = new Map(), contextos = [], problemas = []
      ws.onmessage = e => {
        const m = JSON.parse(e.data)
        if (m.id) espera.get(m.id)(m)
        if (m.method === 'Runtime.executionContextCreated') contextos.push(m.params.context.id)
        if (m.method === 'Runtime.exceptionThrown') problemas.push(m.params.exceptionDetails.exception?.description)
      }
      const cdp = (method, params = {}) => new Promise(ok => { espera.set(++n, ok); ws.send(JSON.stringify({ id: n, method, params })) })
      await cdp('Runtime.enable')
      for (const contextId of contextos) {
        const js = async expression => { const r = (await cdp('Runtime.evaluate', { contextId, expression, returnByValue: true })).result; if (r?.exceptionDetails) throw new Error(r.exceptionDetails.exception.description); return r?.result?.value }
        if (await js('!!document.getElementById("topo") && document.getElementById("topo").children.length > 0').catch(() => false)) {
          const ate = async (x, oque) => { for (let i = 0; i < 100; i++) { if (await js(x)) return; await dorme(100) } throw new Error(`não aconteceu: ${oque}; tela: ${(await js('document.body.innerText')).slice(0, 600)}`) }
          return { js, ate, problemas, fechar: () => ws.close() }
        }
      }
      ws.close()
    }
    vistos.splice(0, 99, ...alvos.map(a => `${a.type} ${a.url.slice(0, 90)}`))
  }
  throw new Error(`a revisão não abriu no VS Code; alvos: ${vistos.join(' | ')}`)
}

const vs = spawn(code, ['--user-data-dir', path.join(p.base, 'perfil'), '--extensions-dir', path.join(p.base, 'ext'), '--skip-welcome', '--skip-release-notes', '--disable-gpu', `--remote-debugging-port=${porta}`,
  `--extensionDevelopmentPath=${aqui}`, `--extensionTestsPath=${aqui}/teste/gravador.js`, p.raiz], { env, stdio: 'ignore' })
const saiu = new Promise(r => vs.on('exit', r))
try {
  const t0 = Date.now()
  const msg = await s.aoVivo(applicationName)
  assert.match(msg, /AO VIVO pronto: o que o Claude escrever/)
  console.log('ligou em', Date.now() - t0, 'ms')
  for (let i = 0; i < 100 && !fs.existsSync(log); i++) await dorme(100)
  const ler = () => fs.readFileSync(log, 'utf8').trim().split('\n').map(l => JSON.parse(l))
  const pronto = async nome => { for (let i = 0; i < 100; i++) { if (ler().some(x => x.editores?.includes(`file:${nome}`))) return; await dorme(150) } throw new Error(`não abriu ${nome}`) }
  const novo = Array.from({ length: 60 }, (_, i) => `export function f${i}(a) {\n  return a + ${i}\n}\n`).join('')
  await s.editar('src/novo.js', novo)
  if (process.env.FOTO) { await dorme(5000); await new Promise(r => spawn('powershell.exe', ['-NoProfile', '-File', process.env.FOTO], { stdio: 'inherit' }).on('exit', r)) }
  await pronto('novo.js')
  await s.editar('antigo.js', base.replace('  70,\n', '  70, // mudou aqui\n  700,\n'))
  await pronto('antigo.js')
  await s.comando(() => p.apagar('sai.txt'))
  await dorme(3000)
  // A revisão: clicar nos botões da página, dentro do VS Code, e ver o disco mudar.
  const revisao = await paginaDaRevisao(porta)
  const clicar = async k => { await revisao.ate(`(() => { const b = document.querySelector('[data-b="${k}"]'); return b && !b.disabled })()`, k); await revisao.js(`document.querySelector('[data-b="${k}"]').click()`) }
  await revisao.ate('document.body.innerText.includes("arquivos pendentes")', 'revisão com os arquivos')
  await revisao.js('[...document.querySelectorAll("#lista button")].find(b => b.textContent.startsWith("antigo.js")).click()')
  if (process.env.FOTO) await new Promise(r => spawn('powershell.exe', ['-NoProfile', '-File', process.env.FOTO], { stdio: 'inherit' }).on('exit', r))
  await clicar('recusar')
  await revisao.ate('document.body.innerText.includes("Recusado")', 'recusar pelo VS Code').catch(async e => { if (p.ler('antigo.js').toString() !== base) throw e })
  assert.equal(p.ler('antigo.js').toString(), base)
  await clicar('desfazer')
  await revisao.ate('[...document.querySelectorAll("#lista button")].some(b => b.textContent.startsWith("antigo.js"))', 'desfazer pelo VS Code')
  assert.ok(p.ler('antigo.js').toString().includes('mudou aqui'))
  await revisao.js('[...document.querySelectorAll("#lista button")].find(b => b.textContent.startsWith("antigo.js")).click()')
  await clicar('comentar')
  await revisao.js('document.querySelector("#campo textarea").value = "pelo VS Code"')
  await clicar('enviar')
  for (let i = 0; i < 60 && !s.registro.chat; i++) await dorme(100)
  assert.match(s.registro.chat, /`antigo\.js` \(arquivo inteiro\):\npelo VS Code/)
  await clicar('ide')
  await dorme(800)
  assert.deepEqual(revisao.problemas, [])
  revisao.fechar()
  console.log('revisão no VS Code: recusar, desfazer, comentar e abrir o arquivo ok')
  fs.writeFileSync(`${log}.fim`, '')
  await Promise.race([saiu, dorme(15000)])
  const l = ler()
  const abertas = l.flatMap((x, i) => (x.abriu ? [i] : []))
  assert.equal(abertas.length, 3)
  const [um, dois, tres] = abertas.map((i, k) => l.slice(i, abertas[k + 1]).filter(x => x.letras !== undefined))
  assert.equal(um[0].lingua, 'javascript')
  console.log('confiável:', l[0].confiavel, '| novo.js:', um.length, 'quadros em', um.at(-1).t - um[0].t, 'ms | antigo.js:', dois.length, 'quadros em', dois.at(-1).t - dois[0].t, 'ms')
  assert.ok(um.length > 50)
  for (let i = 1; i < um.length; i++) assert.ok(um[i].letras >= um[i - 1].letras)
  // No Windows a aba conta cada quebra de linha como duas letras.
  assert.equal(um.at(-1).letras - (um.at(-1).linhas - 1), novo.length)
  // A tela desceu junto com a digitação.
  assert.ok(um.at(-1).visivel > 150, `última linha visível: ${um.at(-1).visivel}`)
  assert.ok(dois.length > 5 && dois.at(-1).visivel >= 71)
  assert.equal(tres.at(-1).letras, 0)
  const abas = l.at(-1).abas
  console.log('abas no fim:', abas)
  assert.deepEqual(abas, ['antigo.js', 'Revisão do Claude'])
  assert.ok(um.at(-1).t - um[0].t < 9000)
  assert.equal(p.ler('src/novo.js').toString(), novo)
  console.log('ok')
} finally {
  if (vs.exitCode === null) { fs.writeFileSync(`${log}.fim`, ''); await Promise.race([saiu, dorme(5000)]); vs.kill() }
  s.fechar()
  await dorme(1000)
  p.limpar()
}
