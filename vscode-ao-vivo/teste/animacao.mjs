// O último quadro tem de ser o arquivo final, e os do meio, a digitação em ordem.
import assert from 'node:assert/strict'
import test from 'node:test'
import animacao from '../animacao.js'
import { trocas } from '../../revisor-de-codigo/hooks/aovivo.ts'

const rodar = (a, b) => [...animacao.quadros(a, trocas(a, b), () => 40)]

test('300 pares aleatórios terminam no arquivo final', () => {
  let semente = 5
  const sorte = n => (semente = (semente * 1103515245 + 12345) & 0x7fffffff) % n
  for (let i = 0; i < 300; i++) {
    const a = Array.from({ length: sorte(20) }, () => `x${sorte(5)}\n`)
    const b = a.flatMap(l => (sorte(4) ? [l] : sorte(2) ? [] : [l, `novo ${sorte(9)}\n`]))
    const [ta, tb] = [a.join('') + (sorte(2) ? 'fim' : ''), b.join('') + (sorte(2) ? 'fim' : 'z')]
    const q = rodar(ta, tb)
    if (ta !== tb) assert.equal(q.at(-1).texto, tb)
    for (const x of q) assert.ok(x.cursor <= x.texto.split('\n').length)
  }
})

test('arquivo novo cresce letra a letra e o trecho novo fica marcado', () => {
  const q = rodar('', 'um\ndois\n')
  assert.ok(q.length > 5)
  for (let i = 1; i < q.length; i++) assert.ok(q[i].texto.startsWith(q[i - 1].texto))
  assert.deepEqual(q.at(-1).novas, [[0, 1]])
  const meio = rodar('a\nb\nc\n', 'a\nBB\nc\n')
  assert.equal(meio[0].texto, 'a\nB\nc\n')
  assert.deepEqual(meio.at(-1).novas, [[1, 1]])
})

test('duração tem limite, e a fila acelera', () => {
  assert.ok((300000 / animacao.porPasso(300000, 40)) * 40 <= 7100)
  assert.ok(animacao.porPasso(5000, 40, 3) > animacao.porPasso(5000, 40))
})
