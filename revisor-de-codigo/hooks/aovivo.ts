import type { EngineInterface } from 'claude-code'
import { copiaDe, impressao, lerBytes } from './armazem.ts'
import type { Contexto, Impressao } from './armazem.ts'
import { comparar } from './diff.ts'
import { idDoChat } from './ponte.ts'
import type { Resultado } from './revisao.ts'
import { decodificar, linhas } from './texto.ts'

// Manda cada mudança pronta para a extensão do VS Code, que anima a digitação.
// A conversa é por arquivos na pasta de dados: nada sai do computador.

type Motor = EngineInterface

/** `linha` conta a partir de 0, com as trocas anteriores já feitas. */
export type Troca = { linha: number; remover: number; inserir: string }

export type Mudanca = { caminho: string; antes: Impressao; depois: Impressao }

const LIMITE = 300 * 1024
const MAX_POR_COMANDO = 8

const pastaDe = (c: Contexto) => `${c.pasta}/ao-vivo`

/** A extensão grava a hora a cada poucos segundos enquanto o projeto está aberto nela. */
async function extensaoViva($: Motor, c: Contexto): Promise<boolean> {
  try {
    const { quando } = JSON.parse(await $.fs.read(`${pastaDe(c)}/vscode.json`))
    return (await $.clock.now()) - quando < 15000
  } catch {
    return false
  }
}

export const SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
$exe = @(
  (Get-Process -Name Code -ErrorAction SilentlyContinue | Where-Object { $_.Path } | Select-Object -First 1 -ExpandProperty Path),
  "$env:LOCALAPPDATA\Programs\Microsoft VS Code\Code.exe",
  "$env:ProgramFiles\Microsoft VS Code\Code.exe"
) | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -First 1
if (-not $exe) { 'NENHUM'; exit }
if ($env:REVISOR_SIMULAR) { "ABRIR $env:REVISOR_RAIZ"; exit }
Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
Start-Process -FilePath $exe -ArgumentList ('"{0}"' -f $env:REVISOR_RAIZ)
'ABERTO'
`

/** A extensão que vai junto com o plugin, em extensao/. */
export const EXTENSAO = 'claude-ao-vivo-0.2.1'

const INSTALAR = String.raw`
$ErrorActionPreference = 'Stop'
$exe = @(
  (Get-Process -Name Code -ErrorAction SilentlyContinue | Where-Object { $_.Path } | Select-Object -First 1 -ExpandProperty Path),
  "$env:LOCALAPPDATA\Programs\Microsoft VS Code\Code.exe",
  "$env:ProgramFiles\Microsoft VS Code\Code.exe"
) | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -First 1
if (-not $exe) { 'NENHUM'; exit }
$ErrorActionPreference = 'Continue'
& (Join-Path (Split-Path $exe) 'bin\code.cmd') --install-extension $env:REVISOR_VSIX --force | Out-Null
exit $LASTEXITCODE
`

/** Instala ou atualiza a extensão do VS Code; true se precisou mexer. */
export async function garantirExtensao($: Motor): Promise<boolean> {
  const casa = await $.env.get('USERPROFILE')
  if (!casa || !/^[A-Za-z]:/.test($.plugin.root) || (await $.env.get('REVISOR_SIMULAR'))) return false
  if (await $.fs.exists(`${casa.replace(/\\/g, '/')}/.vscode/extensions/meus-mods.${EXTENSAO}`)) return false
  const r = await $.process.run(['powershell.exe', '-NoProfile', '-NonInteractive', '-Command', INSTALAR], {
    timeoutMs: 60000, env: { REVISOR_VSIX: `${$.plugin.root}/extensao/${EXTENSAO}.vsix`.replace(/\//g, '\\') },
  })
  if (r.exitCode !== 0) throw new Error(`a extensão do VS Code não pôde ser instalada: ${(r.stderr || r.stdout).trim().slice(0, 200)}`)
  return r.stdout.trim() !== 'NENHUM'
}

let jaAbriu = false

async function abrirVsCode($: Motor, c: Contexto): Promise<string> {
  jaAbriu = true
  const r = await $.process.run(['powershell.exe', '-NoProfile', '-NonInteractive', '-Command', SCRIPT], {
    timeoutMs: 20000, env: { REVISOR_RAIZ: c.raiz.replace(/\//g, '\\') },
  })
  if (r.exitCode !== 0) throw new Error(r.stderr.trim().slice(0, 200))
  return r.stdout.trim()
}

/** Diz à extensão de qual projeto é esta pasta. */
export async function prepararAoVivo($: Motor, c: Contexto): Promise<void> {
  const arquivo = `${pastaDe(c)}/projeto.json`
  if (!(await $.fs.exists(arquivo))) await $.fs.write(arquivo, JSON.stringify({ raiz: c.raiz }))
}

/** Pede à extensão para abrir a revisão deste chat ao lado do código. */
export async function mostrarRevisao($: Motor, c: Contexto): Promise<void> {
  await $.fs.write(`${pastaDe(c)}/tela.json`, JSON.stringify({ chat: await idDoChat($), abrir: await $.clock.now() }))
}

/** Deixa o VS Code pronto para receber as mudanças. */
export async function ligarAoVivo($: Motor, c: Contexto): Promise<Resultado> {
  await prepararAoVivo($, c)
  if (!(await extensaoViva($, c))) {
    if ((await abrirVsCode($, c)) === 'NENHUM') return { ok: false, texto: 'O VS Code não foi encontrado neste computador.' }
    // Com muitas extensões, o VS Code leva mais de 15 s para ligar esta.
    for (let i = 0; i < 90 && !(await extensaoViva($, c)); i++) await $.clock.sleep(500)
    if (!(await extensaoViva($, c))) {
      return { ok: false, texto: 'O AO VIVO está ligado, mas a extensão "Claude ao vivo" não respondeu. Confira se ela está instalada e ativa no VS Code; se ele já estava aberto, feche e abra de novo.' }
    }
  }
  return { ok: true, texto: 'AO VIVO pronto: o que o Claude escrever aparece sendo digitado no VS Code, com a revisão ao lado.' }
}

/** O texto de um estado do arquivo, com \n; undefined se não dá para animar. */
async function textoDe($: Motor, caminho: string, marca: Impressao): Promise<string | undefined> {
  if (marca === 'ausente') return ''
  if (marca.startsWith('grande:')) return undefined
  const lido = decodificar(await lerBytes($, caminho))
  return lido.tipo === 'texto' && lido.texto.length <= LIMITE ? lido.texto.replace(/\r\n/g, '\n') : undefined
}

export function trocas(antes: string, depois: string): Troca[] {
  const saida: Troca[] = []
  let atual: Troca | undefined
  let linha = 0
  for (const op of comparar(linhas(antes), linhas(depois))) {
    if (op.tipo === ' ') atual = undefined
    else {
      if (!atual) saida.push((atual = { linha, remover: 0, inserir: '' }))
      if (op.tipo === '-') atual.remover++
      else atual.inserir += op.texto
    }
    if (op.tipo !== '-') linha++
  }
  return saida
}

let ordem = 0

/** Põe as mudanças na fila da extensão. Quem chama trata a falha: ela nunca pode parar o Claude. */
export async function transmitir($: Motor, c: Contexto, mudancas: Mudanca[]): Promise<void> {
  if (mudancas.length === 0) return
  await prepararAoVivo($, c)
  const agora = await $.clock.now()
  // Sem ninguém lendo, a fila não pode crescer para sempre.
  for (const f of await $.fs.list(pastaDe(c))) {
    if (/^\d+-\d+\.json$/.test(f.name) && f.mtimeMs < agora - 120000) await $.fs.remove(`${pastaDe(c)}/${f.name}`).catch(() => undefined)
  }
  for (const m of mudancas.slice(0, MAX_POR_COMANDO)) {
    const copia = copiaDe(c, m.antes)
    if (m.antes !== 'ausente' && (await impressao($, copia)) !== m.antes) continue
    const antes = await textoDe($, copia, m.antes)
    const depois = await textoDe($, m.caminho, m.depois)
    if (antes === undefined || depois === undefined) continue
    const lista = trocas(antes, depois)
    if (lista.length === 0) continue
    const nome = `${agora}-${String(++ordem).padStart(6, '0')}.json`
    await $.fs.write(`${pastaDe(c)}/${nome}`, JSON.stringify({ caminho: m.caminho, apagado: m.depois === 'ausente', antes, trocas: lista }))
  }
  // Uma vez por sessão: se a pessoa fechar o VS Code depois, ele não volta sozinho.
  if (!jaAbriu && !(await extensaoViva($, c))) void abrirVsCode($, c).catch(() => undefined)
}
