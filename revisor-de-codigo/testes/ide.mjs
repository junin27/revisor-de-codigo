// Roda o script de verdade no PowerShell, com uma lista de programas de mentira.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import test from 'node:test'
import { SCRIPT } from '../hooks/ide.ts'

const rodar = processos => execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
  `function Get-Process { ${processos.map(([n, t, h]) => `[pscustomobject]@{ProcessName='${n}';MainWindowTitle='${t}';MainWindowHandle=1;Path='C:\\x.exe';StartTime=[datetime]'2026-01-01T0${h}:00'}`).join(';')} }\n${SCRIPT}`],
  { encoding: 'utf8', env: { ...process.env, REVISOR_SIMULAR: '1', REVISOR_RAIZ: 'D:\\Meus Projetos\\loja', REVISOR_ARQUIVO: 'D:\\Meus Projetos\\loja\\a $(b).js', REVISOR_LINHA: '12' } }).trim()

test('nenhuma IDE aberta', () => assert.equal(rodar([['chrome', 'loja', 1]]), 'NENHUMA'))
test('prefere a IDE com o projeto aberto, senão a mais recente', () => {
  assert.equal(rodar([['Cursor', 'outro', 5], ['Code', 'a.js - loja - Visual Studio Code', 1]]), 'Code "D:\\Meus Projetos\\loja" --goto "D:\\Meus Projetos\\loja\\a $(b).js:12"')
  assert.match(rodar([['Code', 'x', 1], ['Cursor', 'y', 5]]), /^Cursor /)
})
test('JetBrains usa --line', () => assert.equal(rodar([['webstorm64', 'loja', 1]]), 'webstorm64 "D:\\Meus Projetos\\loja" --line 12 "D:\\Meus Projetos\\loja\\a $(b).js"'))
