// Roda o script de verdade no PowerShell, sem abrir nada.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import test from 'node:test'
import { SCRIPT } from '../hooks/janela.ts'

const rodar = (preparo, titulo = 'Revisão - loja') => execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `${preparo}\n${SCRIPT}`],
  { encoding: 'utf8', env: { ...process.env, REVISOR_SIMULAR: '1', REVISOR_TITULO: titulo, REVISOR_PAGINA: 'http://127.0.0.1:5000/abc/', REVISOR_PERFIL: 'C:\\Meus Dados\\perfil' } }).trim()
const comAberta = t => `function New-Object { $o = [pscustomobject]@{}; $o | Add-Member ScriptMethod AppActivate { param($x) $x -eq '${t}' }; $o }`

test('abre sem abas, maximizada e em perfil separado', () => {
  const saida = rodar(`${comAberta('Outra')}; function Get-ItemProperty { param($Path) if ($Path -match 'chrome') { [pscustomobject]@{'(default)'="$env:SystemRoot\\explorer.exe"} } }`)
  assert.match(saida, /explorer\.exe --app="http:\/\/127\.0\.0\.1:5000\/abc\/" --user-data-dir="C:\\Meus Dados\\perfil" --start-maximized/)
})
test('janela já aberta não abre outra', () => assert.equal(rodar(comAberta('Revisão - loja')), 'JA_ABERTA'))
