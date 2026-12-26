// Leitura de bytes para exibição. Nada daqui é usado para gravar arquivos:
// restaurar um original sempre devolve os bytes exatos que foram guardados.

export type Decodificado =
  | { tipo: 'texto'; texto: string; codificacao: string }
  | { tipo: 'binario' }

export function decodificar(bytes: Uint8Array): Decodificado {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    return { tipo: 'texto', texto: utf16(bytes, true), codificacao: 'UTF-16 LE' }
  }
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    return { tipo: 'texto', texto: utf16(bytes, false), codificacao: 'UTF-16 BE' }
  }
  if (bytes.subarray(0, 8000).includes(0)) return { tipo: 'binario' }

  const temBom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf
  const corpo = temBom ? bytes.subarray(3) : bytes
  const texto = new TextDecoder().decode(corpo)
  // U+FFFD só aparece se os bytes não eram UTF-8 (ou se o arquivo o contém).
  if (texto.includes('\uFFFD') && !contemSubstituto(corpo)) {
    return { tipo: 'texto', texto: latin1(corpo), codificacao: 'ANSI (Latin-1)' }
  }
  return { tipo: 'texto', texto, codificacao: temBom ? 'UTF-8 com BOM' : 'UTF-8' }
}

function contemSubstituto(bytes: Uint8Array): boolean {
  for (let i = 0; i + 2 < bytes.length; i++) {
    if (bytes[i] === 0xef && bytes[i + 1] === 0xbf && bytes[i + 2] === 0xbd) return true
  }
  return false
}

function deCodigos(codigos: number[]): string {
  let saida = ''
  for (let i = 0; i < codigos.length; i += 8192) {
    saida += String.fromCharCode(...codigos.slice(i, i + 8192))
  }
  return saida
}

function latin1(bytes: Uint8Array): string {
  return deCodigos(Array.from(bytes))
}

function utf16(bytes: Uint8Array, menorPrimeiro: boolean): string {
  const codigos: number[] = []
  for (let i = 2; i + 1 < bytes.length; i += 2) {
    const a = bytes[i] as number
    const b = bytes[i + 1] as number
    codigos.push(menorPrimeiro ? a | (b << 8) : (a << 8) | b)
  }
  return deCodigos(codigos)
}

/** Separa em linhas guardando o terminador de cada uma (\r\n, \n ou nada). */
export function linhas(texto: string): string[] {
  return texto.match(/[^\n]*\n|[^\n]+$/g) ?? []
}

/** As mesmas linhas de `linhas`, em bytes, para remontar o arquivo sem recodificar. */
export function linhasEmBytes(bytes: Uint8Array): { marca: Uint8Array; linhas: Uint8Array[] } {
  const u16 = (bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff)
  const marca = u16 ? 2 : bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0
  const passo = u16 ? 2 : 1
  const baixo = bytes[0] === 0xff ? 0 : 1
  const saida: Uint8Array[] = []
  let inicio = marca
  for (let i = marca; i + passo <= bytes.length; i += passo) {
    const fim = u16 ? bytes[i + baixo] === 0x0a && bytes[i + 1 - baixo] === 0 : bytes[i] === 0x0a
    if (!fim) continue
    saida.push(bytes.subarray(inicio, i + passo))
    inicio = i + passo
  }
  if (inicio < bytes.length) saida.push(bytes.subarray(inicio))
  return { marca: bytes.subarray(0, marca), linhas: saida }
}

export function quebraDeLinha(texto: string): 'CRLF' | 'LF' | 'mista' | 'nenhuma' {
  const total = texto.split('\n').length - 1
  if (total === 0) return 'nenhuma'
  const crlf = texto.split('\r\n').length - 1
  return crlf === total ? 'CRLF' : crlf === 0 ? 'LF' : 'mista'
}

/** Texto de fora (IA, erros) pronto para a tela: o app recusa caracteres de controle. */
export function semControle(texto: string): string {
  return texto.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, '')
}

/** Linha pronta para a tela: sem terminador nem caracteres de controle. */
export function paraTela(linha: string): string {
  const limpa = linha.replace(/\r?\n$/, '').replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, '·')
  return limpa.length > 2000 ? `${limpa.slice(0, 2000)}… (linha cortada)` : limpa
}
