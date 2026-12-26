// O diff gerado precisa ser aceito pelo git e reconstruir o arquivo novo.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { comparar, contar, emPartes, trechos } from '../hooks/diff.ts'
import { linhas } from '../hooks/texto.ts'

test('300 pares aleatórios: ops reconstroem os dois lados', () => {
  let semente = 7
  const sorte = n => (semente = (semente * 1103515245 + 12345) & 0x7fffffff) % n
  for (let i = 0; i < 300; i++) {
    const a = Array.from({ length: sorte(40) }, () => `${sorte(6)}\n`)
    const b = a.flatMap(l => (sorte(4) ? [l] : sorte(2) ? [] : [l, `n${sorte(9)}\n`]))
    const ops = comparar(a, b)
    assert.deepEqual(ops.filter(o => o.tipo !== '+').map(o => o.texto), a)
    assert.deepEqual(ops.filter(o => o.tipo !== '-').map(o => o.texto), b)
  }
})

test('git apply aceita o diff, inteiro ou em partes', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'revisor-diff-'))
  const a = Array.from({ length: 400 }, (_, i) => `linha ${i}`).join('\n') + '\n'
  const pares = [
    [a, a.replace('linha 10\n', '').replace('linha 200\n', 'X\nY\n').replace(/linha 399\n$/, 'fim')],
    ['a\nb', 'a\nb\n'], ['x\n', 'y\n'], ['1\n2\n3\n4\n5\n6\n7\n8\n9\n', '0\n1\n2\n3\n4\n5\n6\n7\n8\n9\n10\n'],
  ]
  for (const [de, para] of pares) for (const limite of [40000, 60]) {
    fs.writeFileSync(path.join(dir, 'f'), de)
    const partes = emPartes(trechos(comparar(linhas(de), linhas(para))), limite)
    execFileSync('git', ['-c', 'core.autocrlf=false', 'apply', '--unidiff-zero', '-'], { cwd: dir, input: `--- a/f\n+++ b/f\n${partes.join('')}` })
    assert.equal(fs.readFileSync(path.join(dir, 'f'), 'utf8'), para)
  }
  fs.rmSync(dir, { recursive: true })
})

test('encontra a menor diferença possível', () => {
  assert.deepEqual(contar(comparar(linhas('a\nb\nc\na\nb\nb\na\n'), linhas('c\nb\na\nb\na\nc\n'))), { adicionadas: 2, removidas: 3 })
})

test('arquivos grandes e totalmente diferentes não travam', () => {
  const t = Date.now()
  const ops = comparar(Array.from({ length: 50000 }, (_, i) => `a${i}\n`), Array.from({ length: 50000 }, (_, i) => `b${i}\n`))
  assert.deepEqual(contar(ops), { adicionadas: 50000, removidas: 50000 })
  assert.ok(Date.now() - t < 3000)
})
