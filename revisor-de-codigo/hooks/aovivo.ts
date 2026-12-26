import type { EngineInterface } from 'claude-code'
import { copiaDe, impressao, lerBytes } from './armazem.ts'
import type { Contexto, Impressao } from './armazem.ts'
import { comparar } from './diff.ts'
import { idDoChat } from './ponte.ts'
import { abrirNaIde, abrirProjeto, semIde } from './ide.ts'
import type { Ide } from './ides.ts'
import type { Resultado } from './revisao.ts'
import { decodificar, linhas } from './texto.ts'

// Manda cada mudança pronta para a IDE escolhida. Nas baseadas no VS Code, a extensão anima a
// digitação; nas outras, o arquivo abre na linha que mudou.
// A conversa é por arquivos na pasta de dados: nada sai do computador.

type Motor = EngineInterface

/** `linha` conta a partir de 0, com as trocas anteriores já feitas. */
export type Troca = { linha: number; remover: number; inserir: string }

export type Mudanca = { caminho: string; antes: Impressao; depois: Impressao }

const LIMITE = 300 * 1024
const MAX_POR_COMANDO = 8

// Até a 0.10 era "ao-vivo". Outro nome impede uma extensão antiga, em outra IDE, de pegar as mudanças.
const pastaDe = (c: Contexto) => `${c.pasta}/ide`

/** A extensão grava a hora a cada poucos segundos enquanto o projeto está aberto na IDE escolhida. */
async function extensaoViva($: Motor, c: Contexto, ide: Ide): Promise<boolean> {
  try {
    const sinal = JSON.parse(await $.fs.read(`${pastaDe(c)}/sinal.json`))
    return sinal.ide === ide.id && (await $.clock.now()) - sinal.quando < 15000
  } catch {
    return false
  }
}

/** A extensão que vai junto com o plugin, em extensao/. */
export const EXTENSAO = 'claude-ao-vivo-0.3.0'

const INSTALAR = String.raw`
& $env:REVISOR_CMD --install-extension $env:REVISOR_VSIX --force | Out-Null
exit $LASTEXITCODE
`

/** Instala ou atualiza a extensão na IDE; true se precisou mexer. */
export async function garantirExtensao($: Motor, ide: Ide): Promise<boolean> {
  const casa = await $.env.get('USERPROFILE')
  if (!ide.comando || !casa || !/^[A-Za-z]:/.test($.plugin.root) || (await $.env.get('REVISOR_SIMULAR'))) return false
  const instaladas = await $.fs.list(`${casa.replace(/\\/g, '/')}/${ide.dados}/extensions`).catch(() => [])
  if (instaladas.some(d => d.name.startsWith(`meus-mods.${EXTENSAO}`))) return false
  const r = await $.process.run(['powershell.exe', '-NoProfile', '-NonInteractive', '-Command', INSTALAR], {
    timeoutMs: 90000, env: { REVISOR_CMD: ide.comando, REVISOR_VSIX: `${$.plugin.root}/extensao/${EXTENSAO}.vsix`.replace(/\//g, '\\') },
  })
  if (r.exitCode !== 0) throw new Error(`a extensão não pôde ser instalada no ${ide.nome}: ${(r.stderr || r.stdout).trim().slice(0, 200)}`)
  return true
}

/** A IDE que já foi aberta nesta sessão. */
let jaAbriu = ''

async function abrirIde($: Motor, c: Contexto, ide: Ide): Promise<boolean> {
  jaAbriu = ide.id
  return abrirProjeto($, c, ide)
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

/** Deixa a IDE pronta para receber as mudanças. */
export async function ligarAoVivo($: Motor, c: Contexto, ide: Ide): Promise<Resultado> {
  if (ide.modo === 'arquivo') {
    if (!(await abrirIde($, c, ide))) return { ok: false, texto: semIde(ide) }
    return { ok: true, texto: `AO VIVO pronto: cada arquivo que o Claude mudar abre no ${ide.nome}. A revisão continua aqui no painel.` }
  }
  await prepararAoVivo($, c)
  if (!(await extensaoViva($, c, ide))) {
    if (!(await abrirIde($, c, ide))) return { ok: false, texto: semIde(ide) }
    // Com muitas extensões, a IDE leva mais de 15 s para ligar esta.
    for (let i = 0; i < 90 && !(await extensaoViva($, c, ide)); i++) await $.clock.sleep(500)
    if (!(await extensaoViva($, c, ide))) {
      return { ok: false, texto: `O AO VIVO está ligado, mas a extensão "Claude ao vivo" não respondeu. Confira se ela está ativa no ${ide.nome}; se ele já estava aberto, feche e abra de novo.` }
    }
  }
  return { ok: true, texto: `AO VIVO pronto: o que o Claude escrever aparece sendo digitado no ${ide.nome}, com a revisão ao lado.` }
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

/** O texto anterior e as trocas; undefined se não há o que mostrar. */
async function lerMudanca($: Motor, c: Contexto, m: Mudanca): Promise<{ antes: string; lista: Troca[] } | undefined> {
  const copia = copiaDe(c, m.antes)
  if (m.antes !== 'ausente' && (await impressao($, copia)) !== m.antes) return undefined
  const antes = await textoDe($, copia, m.antes)
  const depois = await textoDe($, m.caminho, m.depois)
  if (antes === undefined || depois === undefined) return undefined
  const lista = trocas(antes, depois)
  return lista.length > 0 ? { antes, lista } : undefined
}

let proximo: (() => Promise<unknown>) | undefined
let abrindo = false

/** Abre na IDE o primeiro arquivo que mudou. Se vierem vários antes de ela responder, vale o último. */
async function seguir($: Motor, c: Contexto, ide: Ide, mudancas: Mudanca[]): Promise<void> {
  for (const m of mudancas) {
    if (m.depois === 'ausente') continue
    const lido = await lerMudanca($, c, m)
    if (!lido) continue
    jaAbriu = ide.id
    proximo = () => abrirNaIde($, c, m.caminho, lido.lista[0]!.linha + 1, ide)
    break
  }
  if (abrindo) return
  abrindo = true
  // O Claude não espera a IDE abrir.
  void (async () => {
    while (proximo) {
      const abrir = proximo
      proximo = undefined
      await abrir().catch(() => undefined)
    }
    abrindo = false
  })()
}

let ordem = 0

/** Põe as mudanças na fila da extensão. Quem chama trata a falha: ela nunca pode parar o Claude. */
export async function transmitir($: Motor, c: Contexto, ide: Ide, mudancas: Mudanca[]): Promise<void> {
  if (mudancas.length === 0) return
  if (ide.modo === 'arquivo') return seguir($, c, ide, mudancas)
  await prepararAoVivo($, c)
  const agora = await $.clock.now()
  // Sem ninguém lendo, a fila não pode crescer para sempre.
  for (const f of await $.fs.list(pastaDe(c))) {
    if (/^\d+-\d+\.json$/.test(f.name) && f.mtimeMs < agora - 120000) await $.fs.remove(`${pastaDe(c)}/${f.name}`).catch(() => undefined)
  }
  for (const m of mudancas.slice(0, MAX_POR_COMANDO)) {
    const lido = await lerMudanca($, c, m)
    if (!lido) continue
    const { antes, lista } = lido
    const nome = `${agora}-${String(++ordem).padStart(6, '0')}.json`
    await $.fs.write(`${pastaDe(c)}/${nome}`, JSON.stringify({ caminho: m.caminho, apagado: m.depois === 'ausente', antes, trocas: lista }))
  }
  // Uma vez por sessão: se a pessoa fechar a IDE depois, ela não volta sozinha.
  if (jaAbriu !== ide.id && !(await extensaoViva($, c, ide))) void abrirIde($, c, ide).catch(() => undefined)
}
