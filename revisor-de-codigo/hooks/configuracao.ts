import type { EngineInterface } from 'claude-code'
import { normalizar } from './armazem.ts'
import type { Contexto } from './armazem.ts'

// As escolhas de cada chat. Sem escolha gravada, tudo desligado.

type Motor = EngineInterface

export type Configuracao = { ativo: boolean; aoVivo: boolean }

const DESLIGADO: Configuracao = { ativo: false, aoVivo: false }

const lidas = new Map<string, Configuracao>()

async function arquivoDoChat($: Motor, c: Contexto): Promise<string> {
  const id = (await $.session.id()).replace(/[^\w-]+/g, '-')
  return normalizar(`${c.pasta}/../chats/${id}.json`)
}

export async function lerConfiguracao($: Motor, c: Contexto): Promise<Configuracao> {
  const arquivo = await arquivoDoChat($, c)
  const pronta = lidas.get(arquivo)
  if (pronta) return pronta
  let lida = DESLIGADO
  if (await $.fs.exists(arquivo)) {
    try {
      const { ativo, aoVivo } = JSON.parse(await $.fs.read(arquivo))
      lida = { ativo: ativo === true, aoVivo: ativo === true && aoVivo === true }
    } catch {
      // Arquivo estragado vale como sem escolha.
    }
  }
  lidas.set(arquivo, lida)
  return lida
}

export async function gravarConfiguracao($: Motor, c: Contexto, nova: Configuracao): Promise<void> {
  const arquivo = await arquivoDoChat($, c)
  await $.fs.write(arquivo, JSON.stringify(nova))
  lidas.set(arquivo, nova)
}
