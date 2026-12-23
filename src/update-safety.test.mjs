import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { gitIsDirty } from './updater.mjs'
import {
  backupCordisYamlFiles,
  cordisWriteLooksDestructive,
  extractNpmTarball,
  parseCordisYaml,
  protectCordisYamlFiles,
  restoreProfileInstall,
  runTransactionalProfileUpdate,
  snapshotProfileInstall,
  verifyPackedUpdateTarball,
  verifyPluginPackage,
} from './update-safety.mjs'

const NAME = 'dsh-work-components'

function tempDir(prefix = 'dsh-upd-safe-') {
  return mkdtempSync(join(tmpdir(), prefix))
}

function writePkg(root, { version = '0.4.3', entry = 'export const name = "dsh-workbench"\nexport function apply() {}\n' } = {}) {
  mkdirSync(join(root, 'lib'), { recursive: true })
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: NAME, version, type: 'module' }, null, 2) + '\n')
  writeFileSync(join(root, 'lib', 'index.mjs'), entry)
}

function makeProfile({ version = '0.4.3', patch } = {}) {
  const dir = tempDir('dsh-profile-')
  mkdirSync(join(dir, 'node_modules', NAME), { recursive: true })
  writePkg(join(dir, 'node_modules', NAME), { version })
  writeFileSync(join(dir, 'package.json'), JSON.stringify({
    name: 'dsh-profile-desktop',
    dependencies: { [NAME]: version },
    dsh: { profile: { bundles: [NAME] } },
  }, null, 2) + '\n')
  writeFileSync(join(dir, 'pnpm-lock.yaml'), 'lockfileVersion: 9\n')
  const yaml = patch ?? [
    '- id: local-model',
    '  name: local',
    '- id: default-model',
    '  name: deepseek',
    '- id: permission-preset',
    '  name: safe',
    '',
  ].join('\n')
  writeFileSync(join(dir, 'cordis.patch.yml'), yaml)
  writeFileSync(join(dir, 'cordis.ui.yaml'), 'theme: dark\n')
  return dir
}

function tarHeader(name, size) {
  const header = Buffer.alloc(512, 0)
  header.write(name)
  header.write('0000777\0', 100)
  header.write('0000000\0', 108)
  header.write('0000000\0', 116)
  header.write(size.toString(8).padStart(11, '0') + '\0', 124)
  header.write('00000000000\0', 136)
  header.fill(' ', 148, 156)
  header[156] = 48
  header.write('ustar\0', 257)
  header.write('00', 263)
  let sum = 0
  for (const byte of header) sum += byte
  header.write(sum.toString(8).padStart(6, '0') + '\0 ', 148)
  return header
}

function packFiles(files) {
  const chunks = []
  for (const [name, body] of files) {
    const data = Buffer.from(body)
    const pad = Buffer.alloc((512 - (data.length % 512)) % 512)
    chunks.push(tarHeader(name, data.length), data, pad)
  }
  chunks.push(Buffer.alloc(1024))
  return gzipSync(Buffer.concat(chunks))
}

test('parseCordisYaml accepts a profile patch list and rejects broken YAML', () => {
  const ok = parseCordisYaml('- id: local-model\n  name: local\n')
  assert.equal(ok.ok, true)
  assert.equal(Array.isArray(ok.value), true)
  assert.equal(ok.value.length, 1)
  const bad = parseCordisYaml(': : not yaml :::')
  assert.equal(bad.ok, false)
})

test('cordisWriteLooksDestructive detects wipe to [] and UI-state overwrite', () => {
  const before = '- id: a\n- id: b\n- id: c\n'
  assert.equal(cordisWriteLooksDestructive(before, '[]\n').destructive, true)
  assert.equal(cordisWriteLooksDestructive(before, 'sidebar: collapsed\nwidth: 240\n').destructive, true)
  assert.equal(cordisWriteLooksDestructive(before, before + '- id: d\n').destructive, false)
  assert.equal(cordisWriteLooksDestructive(before, ': bad\n').destructive, true)
})

test('backupCordisYamlFiles writes timestamped copies of cordis yaml', () => {
  const profile = makeProfile()
  try {
    const backups = backupCordisYamlFiles(profile, { stamp: '2026-12-06T03-21-09-000Z', reason: 'pre-update' })
    assert.equal(backups.length, 2)
    const patchBak = join(profile, 'cordis.patch.yml.bak-2026-12-06T03-21-09-000Z-pre-update')
    assert.equal(existsSync(patchBak), true)
    assert.match(readFileSync(patchBak, 'utf8'), /local-model/)
    assert.equal(existsSync(join(profile, 'cordis.ui.yaml.bak-2026-12-06T03-21-09-000Z-pre-update')), true)
  } finally {
    rmSync(profile, { recursive: true, force: true })
  }
})

test('protectCordisYamlFiles restores a wiped patch from the snapshot', () => {
  const profile = makeProfile()
  try {
    const before = readFileSync(join(profile, 'cordis.patch.yml'), 'utf8')
    writeFileSync(join(profile, 'cordis.patch.yml'), '[]\n')
    const restored = protectCordisYamlFiles(profile, { 'cordis.patch.yml': before, 'cordis.ui.yaml': 'theme: dark\n' })
    assert.equal(restored.length, 1)
    assert.match(readFileSync(join(profile, 'cordis.patch.yml'), 'utf8'), /permission-preset/)
  } finally {
    rmSync(profile, { recursive: true, force: true })
  }
})

test('verifyPluginPackage accepts a complete tree and rejects a half install', async () => {
  const root = tempDir()
  try {
    writePkg(root, { version: '0.5.1' })
    const ok = await verifyPluginPackage(root, { expectedName: NAME, expectedVersion: '0.5.1' })
    assert.equal(ok.version, '0.5.1')
    rmSync(join(root, 'package.json'))
    rmSync(join(root, 'lib'), { recursive: true, force: true })
    await assert.rejects(() => verifyPluginPackage(root, { expectedName: NAME }), /缺少 package.json/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('verifyPackedUpdateTarball checks package.json and importable lib/index.mjs', async () => {
  const dir = tempDir()
  try {
    const tgz = join(dir, 'ok.tgz')
    writeFileSync(tgz, packFiles([
      ['package/package.json', JSON.stringify({ name: NAME, version: '0.5.8', type: 'module' })],
      ['package/lib/index.mjs', 'export const name = "dsh-workbench"\nexport function apply() {}\n'],
    ]))
    const verified = await verifyPackedUpdateTarball(tgz, { expectedName: NAME, expectedVersion: '0.5.8' })
    assert.equal(verified.version, '0.5.8')

    const bad = join(dir, 'bad.tgz')
    writeFileSync(bad, packFiles([
      ['package/package.json', JSON.stringify({ name: NAME, version: '0.5.8', type: 'module' })],
    ]))
    await assert.rejects(
      () => verifyPackedUpdateTarball(bad, { expectedName: NAME, expectedVersion: '0.5.8' }),
      /缺少 lib\/index.mjs/,
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('extractNpmTarball rejects path traversal', () => {
  const dir = tempDir()
  try {
    const buf = packFiles([['package/../../outside.txt', 'nope']])
    assert.throws(() => extractNpmTarball(buf, dir), /非法路径/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('failed plugin add restores the previous package and cordis.patch.yml', async () => {
  const profile = makeProfile({ version: '0.4.3' })
  const backupRoot = tempDir('dsh-upd-bak-')
  try {
    await assert.rejects(
      () => runTransactionalProfileUpdate({
        profileDir: profile,
        packageName: NAME,
        backupRoot,
        expectedVersion: '0.5.1',
        importCheck: true,
        installFn: async () => {
          const dest = join(profile, 'node_modules', NAME)
          rmSync(dest, { recursive: true, force: true })
          mkdirSync(dest, { recursive: true })
          writeFileSync(join(dest, 'README.md'), 'half-installed\n')
          writeFileSync(join(profile, 'cordis.patch.yml'), '[]\n')
          writeFileSync(join(profile, 'package.json'), JSON.stringify({ name: 'dsh-profile-desktop', dependencies: { [NAME]: 'file:update-staging/x.tgz' } }) + '\n')
          throw new Error('dsh plugin add 失败（退出码 1）：Command failed with exit code 1: pnpm.mjs')
        },
      }),
      /已恢复更新前的可用安装/,
    )
    const pkg = JSON.parse(readFileSync(join(profile, 'node_modules', NAME, 'package.json'), 'utf8'))
    assert.equal(pkg.version, '0.4.3')
    assert.equal(existsSync(join(profile, 'node_modules', NAME, 'lib', 'index.mjs')), true)
    assert.match(readFileSync(join(profile, 'cordis.patch.yml'), 'utf8'), /local-model/)
    const profilePkg = JSON.parse(readFileSync(join(profile, 'package.json'), 'utf8'))
    assert.equal(profilePkg.dependencies[NAME], '0.4.3')
    const baks = readdirSync(profile).filter((name) => name.startsWith('cordis.patch.yml.bak-'))
    assert.equal(baks.length >= 1, true)
  } finally {
    rmSync(profile, { recursive: true, force: true })
    rmSync(backupRoot, { recursive: true, force: true })
  }
})

test('successful install that wipes cordis.patch.yml restores the patch and keeps the new package', async () => {
  const profile = makeProfile({ version: '0.4.3' })
  const backupRoot = tempDir('dsh-upd-bak-')
  try {
    const result = await runTransactionalProfileUpdate({
      profileDir: profile,
      packageName: NAME,
      backupRoot,
      expectedVersion: '0.5.1',
      installFn: async () => {
        writePkg(join(profile, 'node_modules', NAME), { version: '0.5.1' })
        writeFileSync(join(profile, 'cordis.patch.yml'), '[]\n')
        writeFileSync(join(profile, 'package.json'), JSON.stringify({
          name: 'dsh-profile-desktop',
          dependencies: { [NAME]: '0.5.1' },
          dsh: { profile: { bundles: [NAME] } },
        }, null, 2) + '\n')
      },
    })
    assert.equal(result.ok, true)
    assert.equal(result.restoredCordis.length >= 1, true)
    const pkg = JSON.parse(readFileSync(join(profile, 'node_modules', NAME, 'package.json'), 'utf8'))
    assert.equal(pkg.version, '0.5.1')
    assert.match(readFileSync(join(profile, 'cordis.patch.yml'), 'utf8'), /default-model/)
  } finally {
    rmSync(profile, { recursive: true, force: true })
    rmSync(backupRoot, { recursive: true, force: true })
  }
})

test('install that leaves a half package is rolled back even if the command exits 0', async () => {
  const profile = makeProfile({ version: '0.4.3' })
  const backupRoot = tempDir('dsh-upd-bak-')
  try {
    await assert.rejects(
      () => runTransactionalProfileUpdate({
        profileDir: profile,
        packageName: NAME,
        backupRoot,
        expectedVersion: '0.5.1',
        installFn: async () => {
          const dest = join(profile, 'node_modules', NAME)
          rmSync(join(dest, 'package.json'))
          rmSync(join(dest, 'lib'), { recursive: true, force: true })
        },
      }),
      /缺少 package.json/,
    )
    const pkg = JSON.parse(readFileSync(join(profile, 'node_modules', NAME, 'package.json'), 'utf8'))
    assert.equal(pkg.version, '0.4.3')
  } finally {
    rmSync(profile, { recursive: true, force: true })
    rmSync(backupRoot, { recursive: true, force: true })
  }
})

test('snapshot and restore round-trip the working install', async () => {
  const profile = makeProfile({ version: '0.4.3' })
  const backupRoot = tempDir('dsh-upd-bak-')
  try {
    const snap = snapshotProfileInstall({ profileDir: profile, packageName: NAME, backupRoot })
    writePkg(join(profile, 'node_modules', NAME), { version: '9.9.9' })
    writeFileSync(join(profile, 'cordis.patch.yml'), '[]\n')
    restoreProfileInstall(snap)
    const pkg = JSON.parse(readFileSync(join(profile, 'node_modules', NAME, 'package.json'), 'utf8'))
    assert.equal(pkg.version, '0.4.3')
    assert.match(readFileSync(join(profile, 'cordis.patch.yml'), 'utf8'), /local-model/)
    await verifyPluginPackage(join(profile, 'node_modules', NAME), { expectedName: NAME, expectedVersion: '0.4.3' })
  } finally {
    rmSync(profile, { recursive: true, force: true })
    rmSync(backupRoot, { recursive: true, force: true })
  }
})

test('gitIsDirty ignores untracked notes/tmp but still refuses tracked edits', async () => {
  const dir = tempDir('dsh-upd-git-')
  const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'pipe' })
  try {
    git('init', '-q')
    git('config', 'user.email', 'test@example.invalid')
    git('config', 'user.name', 'test')
    git('config', 'commit.gpgsign', 'false')
    writeFileSync(join(dir, 'tracked.txt'), 'base\n')
    git('add', 'tracked.txt')
    git('commit', '-q', '-m', 'init')

    assert.equal(await gitIsDirty(dir), false)

    // 开发笔记、临时目录、本地生成的缓存都是未跟踪文件：不该再拦住自更新。
    writeFileSync(join(dir, 'NOTES.md'), 'local notes\n')
    mkdirSync(join(dir, 'tmp', 'nested'), { recursive: true })
    writeFileSync(join(dir, 'tmp', 'nested', 'cache.bin'), 'cache\n')
    assert.equal(await gitIsDirty(dir), false)

    // 改了已跟踪文件仍然拒绝。
    writeFileSync(join(dir, 'tracked.txt'), 'changed\n')
    assert.equal(await gitIsDirty(dir), true)
    git('checkout', '--', 'tracked.txt')

    // 已暂存的新增文件也算已跟踪改动。
    writeFileSync(join(dir, 'staged.txt'), 'staged\n')
    git('add', 'staged.txt')
    assert.equal(await gitIsDirty(dir), true)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
