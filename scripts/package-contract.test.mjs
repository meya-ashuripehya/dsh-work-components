import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { installedHostPackages, packageContractProblems } from './package-contract.mjs'
import { packagePrivacyProblems } from './package-privacy.mjs'

test('privacy scan rejects embedded machine snapshots and accepts runtime hardware guidance', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'dsw-hardware-privacy-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'guidance.mjs')
  writeFileSync(file, '本机显卡快照（2099-01-01）：Example GPU，显存 99GB。')
  assert.match(packagePrivacyProblems(dir).join(), /hardware snapshot/)
  writeFileSync(file, '本地生图前先查询当前机器的实际显卡和显存。')
  assert.deepEqual(packagePrivacyProblems(dir), [])
})

test('release manifest discloses behavior and excludes bundled QQ from production', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)))
  assert.deepEqual(packageContractProblems(pkg), [])
  assert.match(packageContractProblems({ ...pkg, dependencies: { '@wsz987/channel-qq': '0.5.1' } }).join(), /channel-qq/)
  assert.match(packageContractProblems({ ...pkg, disclosure: {} }).join(), /permissions/)
})

test('production inspection finds transitive nested host packages, not just root dependencies', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'dsw-contract-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const pkg = (path, name) => { mkdirSync(path, { recursive: true }); writeFileSync(join(path, 'package.json'), JSON.stringify({ name, version: '1.0.0' })) }
  const nm = join(dir, 'node_modules')
  pkg(join(nm, 'third-party'), 'third-party')
  const nested = join(nm, 'third-party', 'node_modules', '@deepseek-ai', 'dsh-settings')
  pkg(nested, '@deepseek-ai/dsh-settings')
  assert.deepEqual(installedHostPackages(nm).map((p) => p.name), ['@deepseek-ai/dsh-settings'])
  rmSync(join(nm, 'third-party', 'node_modules'), { recursive: true })
  assert.deepEqual(installedHostPackages(nm), [])
})
