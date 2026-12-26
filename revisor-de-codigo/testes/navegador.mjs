// A tela ampliada num Chrome de verdade, sem janela: cliques de mouse e teclado contra o mod real.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { projeto, sessao } from './motor.mjs'

process.env.REVISOR_SIMULAR = '1'
const chrome = process.env.CHROME_EXE ?? path.join(process.env.ProgramFiles, 'Google/Chrome/Application/chrome.exe')
const dorme = ms => new Promise(r => setTimeout(r, ms))
async function ate(fn, oque, ms = 8000) {
  let ultimo
  for (const fim = Date.now() + ms; Date.now() < fim; await dorme(50)) { try { const v = await fn(); if (v) return v; ultimo = v } catch (e) { ultimo = e.message } }
  if (process.env.FOTOS) await foto('falha')
  throw new Error(`não aconteceu: ${oque} (${ultimo}); chat: ${s.registro.chat}; tela: ${(await js('document.body.innerText')).slice(0, 700)}`)
}

const base = Array.from({ length: 60 }, (_, i) => `export function soma${i}(a, b) {\n  return a + b + ${i}\n}\n`).join('')
const p = projeto({ 'a.js': base, 'c.txt': 'c\n' })
const s = await sessao(p); s.noDesktop()
await s.editar('a.js', base.replace('a + b + 3\n', 'Number(a) + b + 3\n').replace('a + b + 50\n', 'a - b + 50 // <b>oi</b>\n'))
await s.editar('b.css', '.a {\n  color: red;\n}\n')
await s.editar('c.txt', 'C\n')
await s.apertar('ampliar')
const url = s.registro.env.REVISOR_PAGINA
const c = spawn(chrome, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${path.join(p.base, 'chrome')}`, '--no-first-run', '--window-size=1300,800', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] })
let js, foto
try {
  const endereco = await new Promise((ok, erro) => { let t = ''; c.stderr.setEncoding('utf8').on('data', d => { t += d; const m = t.match(/ws:\/\/[^\s]+/); if (m) ok(m[0]) }); c.on('exit', () => erro(new Error(t))) })
  const { host } = new URL(endereco)
  const alvo = (await (await fetch(`http://${host}/json`)).json()).find(x => x.type === 'page')
  const ws = new WebSocket(alvo.webSocketDebuggerUrl)
  await new Promise(r => { ws.onopen = r })
  let n = 0
  const espera = new Map(), problemas = []
  ws.onmessage = e => {
    const m = JSON.parse(e.data)
    if (m.id) { const [ok, erro] = espera.get(m.id); m.error ? erro(new Error(m.error.message)) : ok(m.result) }
    if (m.method === 'Runtime.exceptionThrown') problemas.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text)
    if (m.method === 'Log.entryAdded' && !/estado\.json|favicon/.test(m.params.entry.url ?? '')) problemas.push(m.params.entry.text)
  }
  const cdp = (method, params = {}) => new Promise((ok, erro) => { espera.set(++n, [ok, erro]); ws.send(JSON.stringify({ id: n, method, params })) })
  js = async expression => { const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception.description); return r.result.value }
  foto = async nome => fs.writeFileSync(path.join(process.env.FOTOS, `${nome}.png`), Buffer.from((await cdp('Page.captureScreenshot')).data, 'base64'))
  await cdp('Runtime.enable'); await cdp('Log.enable'); await cdp('Page.enable')
  await cdp('Page.navigate', { url })
  const tela = () => js('document.body.innerText')
  const mouse = (type, x, y, extra = {}) => cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, ...extra })
  const onde = sel => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e || e.disabled) return; e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); const x = Math.min(r.x + r.width / 2, innerWidth - 30), y = r.y + r.height / 2; const t = document.elementFromPoint(x, y); return e.contains(t) ? { x, y } : undefined })()`)
  const clicar = async sel => { const { x, y } = await ate(() => onde(sel), `clicável: ${sel}`); await mouse('mousePressed', x, y); await mouse('mouseReleased', x, y) }
  const bt = k => `[data-b="${k}"]`
  const digitar = text => cdp('Input.insertText', { text })
  const FOTOS = process.env.FOTOS

  await ate(async () => (await tela()).includes('3 arquivos pendentes'), 'abrir')
  assert.match(await tela(), /Arquivo 1 de 3/)
  if (FOTOS) await foto('1-aberta')

  // Bloco: recusar o segundo, aceitar o primeiro.
  await clicar(bt('recusar-bloco-2'))
  await ate(() => p.ler('a.js').toString() === base.replace('a + b + 3\n', 'Number(a) + b + 3\n'), 'recusar bloco')
  await clicar(bt('desfazer'))
  await ate(() => p.ler('a.js').toString().includes('<b>oi</b>'), 'desfazer bloco')

  await ate(() => onde(bt('recusar-bloco-2')), 'o bloco volta à tela')

  // Arrastar sobre as linhas e comentar.
  const l = i => `#diff [data-i="${i}"] .x`
  await ate(() => onde(l(1)), 'linhas'); await js('document.getElementById("corpo").scrollTo(0,0)')
  const pos = i => js(`(() => { const r = document.querySelector(${JSON.stringify(l(i))}).getBoundingClientRect(); return { x: r.x + 60, y: r.y + r.height / 2 } })()`)
  const [d, a] = [await pos(1), await pos(3)]
  await mouse('mousePressed', d.x, d.y); await mouse('mouseMoved', a.x, a.y); await mouse('mouseReleased', a.x, a.y)
  await ate(async () => /a\.js · linhas \d+–\d+/.test(await tela()), 'escolher linhas')
  await clicar(bt('compor-comentario'))
  await digitar('troque o nome')
  // Uma mudança em outro arquivo não pode apagar o que está sendo digitado.
  await s.editar('d.txt', 'novo\n')
  await ate(async () => (await tela()).includes('4 arquivos pendentes'), 'chegar mudança nova')
  assert.equal(await js('document.querySelector("#campo textarea").value'), 'troque o nome')
  if (FOTOS) await foto('2-comentario')
  await clicar(bt('enviar'))
  await ate(() => /Comentário da revisão em `a\.js` \(linhas [^]*troque o nome/.test(s.registro.chat), 'comentário no chat')
  await ate(async () => !(await js('!!document.querySelector("#campo")')), 'campo fecha')

  // Perguntar e continuar a conversa.
  s.registro.ia = async () => ({ isAnswered: true, text: 'Use **assim**:\n```js\nconst x = 1\n```\n<img src=x onerror=alert(1)>' })
  await clicar(bt('perguntar')); await digitar('por quê?'); await clicar(bt('enviar'))
  await ate(async () => (await js('document.querySelector("#conversa pre")?.textContent')) === 'const x = 1', 'resposta')
  assert.equal(await js('document.querySelectorAll("#conversa img").length'), 0)
  s.registro.ia = async () => ({ isAnswered: true, text: 'segunda resposta' })
  await js('document.querySelector("#conversa textarea").focus()'); await digitar('e agora?')
  await clicar(bt('continuar-1'))
  await ate(async () => (await tela()).includes('segunda resposta'), 'continuar')
  assert.match(s.registro.pedido.prompt, /por quê\?/)
  if (FOTOS) await foto('3-pergunta')
  await clicar(bt('fechar-1'))

  // Analisar e ir até a linha.
  s.registro.ia = async () => ({ isAnswered: true, text: JSON.stringify({ problemas: [{ gravidade: 'alta', tipo: 'bug', arquivo: 'a.js', linha: 152, problema: 'Subtrai em vez de somar.', sugestao: 'Troque - por +.' }] }) })
  await clicar(bt('analisar'))
  await ate(async () => (await tela()).includes('Subtrai em vez de somar.'), 'análise')
  await clicar(bt('ver-problema-1'))
  await ate(() => js('(() => { const r = document.querySelector(".escolhida")?.getBoundingClientRect(); return r && r.top > 0 && r.bottom < innerHeight && document.querySelector(".escolhida").innerText.includes("a - b") })()'), 'ver no diff')
  if (FOTOS) await foto('4-analise')
  await clicar(bt('fechar-analise'))

  // Conflito: só recusa depois de confirmar.
  await js('[...document.querySelectorAll("#lista button")].find(b => b.textContent.startsWith("c.txt")).click()')
  p.gravar('c.txt', 'C\nminha\n')
  await clicar(bt('restaurar')); await clicar(bt('cancelar'))
  await dorme(500); assert.equal(p.ler('c.txt').toString(), 'C\nminha\n')
  await clicar(bt('restaurar')); await clicar(bt('confirmar'))
  await ate(() => p.ler('c.txt').toString() === 'c\n', 'restaurar')

  // Tela estreita, como uma coluna do VS Code.
  await cdp('Emulation.setDeviceMetricsOverride', { width: 520, height: 800, deviceScaleFactor: 1, mobile: false })
  await dorme(300)
  assert.equal(await js('document.documentElement.scrollWidth <= innerWidth'), true)
  if (FOTOS) { await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] }); await js('document.querySelector("#lista button").click()'); await foto('5-estreita') }
  await cdp('Emulation.clearDeviceMetricsOverride')

  await clicar(bt('recusar-tudo')); await clicar(bt('confirmar'))
  await ate(async () => (await tela()).includes('Nenhuma mudança pendente'), 'recusar tudo')
  assert.equal(p.ler('a.js').toString(), base)
  assert.equal(p.existe('b.css') || p.existe('d.txt'), false)

  assert.deepEqual(problemas, [])
  // O Claude fechou: a janela avisa e não finge que funciona.
  s.fechar()
  await ate(async () => (await tela()).includes('A ligação com o Claude acabou'), 'avisar que acabou')
  assert.equal(await js('document.title'), 'Revisão encerrada')
  console.log('ok')
} finally {
  c.kill(); s.fechar(); await dorme(1200); p.limpar()
}
process.exit(0)
