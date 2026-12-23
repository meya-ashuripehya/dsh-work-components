/**
 * 自更新安全网：安装前校验、profile 快照、失败回滚，以及 cordis YAML 备份 / 校验。
 *
 * 官方 `dsh plugin add` 会改写 profile 的 node_modules 与清单。该命令失败时，
 * pnpm 可能留下半装目录（缺 package.json / lib/），宿主仍按 dsh.profile.bundles
 * 加载本插件，导致无法启动。本模块不手改安装结果，只在调用官方命令前后做快照与恢复。
 *
 * 插件自身从不写 profile 的 cordis.patch.yml。若更新路径上该文件被清空、改成
 * 无法解析的 YAML，或从非空数组变成其它结构，则从带时间戳的备份恢复。
 */
import { execFile } from 'node:child_process'
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { gunzipSync } from 'node:zlib'
import yaml from 'js-yaml'

const execFileAsync = promisify(execFile)
const CORDIS_YAML_RE = /^cordis(?:\..+)?\.ya?ml$/i
const CORDIS_BACKUP_KEEP = 10
const PROFILE_META_FILES = [
  'package.json',
  'package-lock.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'npm-shrinkwrap.json',
]

const jsTag = (kind) => new yaml.Type('tag:yaml.org,2002:js', { kind, construct: (data) => ({ $js: data }) })
const YAML_SCHEMA = yaml.DEFAULT_SCHEMA.extend([jsTag('scalar'), jsTag('mapping'), jsTag('sequence')])

function stampNow(d = new Date()) {
  return d.toISOString().replace(/[:.]/g, '-')
}

function safeReal(p) {
  try { return realpathSync(p) } catch { return resolve(p) }
}

function isInside(parent, child) {
  const root = resolve(parent)
  const target = resolve(child)
  return target === root || target.startsWith(root + sep)
}

/** 解析 Cordis YAML；`!!js` 按原文保留，不求值。 */
export function parseCordisYaml(text) {
  const raw = String(text ?? '')
  if (!raw.trim()) return { ok: true, value: null, empty: true }
  try {
    return { ok: true, value: yaml.load(raw, { schema: YAML_SCHEMA }), empty: false }
  } catch (error) {
    return { ok: false, error: String(error?.message || error), empty: false }
  }
}

export function cordisEntryCount(value) {
  if (value == null) return 0
  if (Array.isArray(value)) return value.length
  if (typeof value === 'object') return Object.keys(value).length
  return 1
}

/**
 * 判断写后的 cordis 文件是否被破坏：无法解析、从非空被清空、或非空数组被改成其它结构。
 * 合法的内容变更（例如新增条目）不算破坏。
 */
export function cordisWriteLooksDestructive(beforeText, afterText) {
  const before = parseCordisYaml(beforeText)
  const after = parseCordisYaml(afterText)
  if (!after.ok) return { destructive: true, reason: `YAML 无法解析：${after.error}` }
  if (!before.ok) return { destructive: false, reason: null }
  const beforeCount = cordisEntryCount(before.value)
  const afterCount = cordisEntryCount(after.value)
  if (beforeCount > 0 && afterCount === 0) {
    return { destructive: true, reason: '原有配置条目被清空' }
  }
  if (beforeCount > 0 && Array.isArray(before.value) && !Array.isArray(after.value) && after.value != null) {
    return { destructive: true, reason: '配置从条目列表被改写成其它结构' }
  }
  return { destructive: false, reason: null }
}

export function listCordisYamlFiles(profileDir) {
  if (!profileDir || !existsSync(profileDir)) return []
  let names = []
  try { names = readdirSync(profileDir) } catch { return [] }
  return names
    .filter((name) => CORDIS_YAML_RE.test(name))
    .map((name) => join(profileDir, name))
    .filter((file) => {
      try { return statSync(file).isFile() } catch { return false }
    })
    .sort()
}

function pruneCordisBackups(file) {
  const dir = dirname(file)
  const prefix = `${basename(file)}.bak-`
  let owned = []
  try {
    owned = readdirSync(dir)
      .filter((name) => name.startsWith(prefix) && /\d{4}-\d{2}-\d{2}T/.test(name))
      .sort()
  } catch {
    return
  }
  for (const name of owned.slice(0, Math.max(0, owned.length - CORDIS_BACKUP_KEEP))) {
    try { rmSync(join(dir, name), { force: true }) } catch { /* ignore */ }
  }
}

/** 写前把 profile 里的 cordis YAML 各留一份带时间戳的备份。 */
export function backupCordisYamlFiles(profileDir, { stamp = stampNow(), reason = 'update' } = {}) {
  const backups = []
  for (const file of listCordisYamlFiles(profileDir)) {
    const target = `${file}.bak-${stamp}-${reason}`
    try {
      writeFileSync(target, readFileSync(file))
      pruneCordisBackups(file)
      backups.push({ file, backup: target })
    } catch {
      /* 单个文件备份失败不阻断更新，后续校验仍会对照快照 */
    }
  }
  return backups
}

function readTextIfExists(file) {
  try { return readFileSync(file, 'utf8') } catch { return null }
}

/**
 * 对照更新前快照检查 cordis YAML。解析失败或条目被清空时写回快照。
 * 返回被恢复的文件列表。
 */
export function protectCordisYamlFiles(profileDir, snapshotFiles = {}) {
  const restored = []
  const names = new Set([
    ...Object.keys(snapshotFiles),
    ...listCordisYamlFiles(profileDir).map((file) => basename(file)),
  ])
  for (const name of names) {
    if (!CORDIS_YAML_RE.test(name)) continue
    const file = join(profileDir, name)
    const before = Object.prototype.hasOwnProperty.call(snapshotFiles, name) ? snapshotFiles[name] : null
    if (before == null) continue
    const after = readTextIfExists(file)
    if (after == null) {
      writeFileSync(file, before, 'utf8')
      restored.push({ file, reason: '文件在更新后消失' })
      continue
    }
    const verdict = cordisWriteLooksDestructive(before, after)
    if (verdict.destructive) {
      writeFileSync(file, before, 'utf8')
      restored.push({ file, reason: verdict.reason })
    }
  }
  return restored
}

function copyPath(from, to) {
  mkdirSync(dirname(to), { recursive: true })
  cpSync(from, to, { recursive: true, dereference: true, force: true })
}

function readLinkTarget(path) {
  try {
    const st = lstatSync(path)
    if (st.isSymbolicLink()) return { symlink: true, target: safeReal(path) }
  } catch { /* missing */ }
  return { symlink: false, target: null }
}

/**
 * 快照 profile 清单、锁文件、cordis YAML，以及当前已安装的插件目录。
 * 备份落在 backupRoot（通常是插件数据目录下的临时文件夹）。
 */
export function snapshotProfileInstall({
  profileDir,
  packageName,
  backupRoot,
} = {}) {
  if (!profileDir) throw new Error('缺少 profile 目录，无法备份当前安装')
  mkdirSync(backupRoot, { recursive: true })
  const files = {}
  const metaDir = join(backupRoot, 'meta')
  mkdirSync(metaDir, { recursive: true })

  for (const name of PROFILE_META_FILES) {
    const src = join(profileDir, name)
    if (!existsSync(src)) continue
    copyPath(src, join(metaDir, name))
    files[name] = true
  }

  const cordis = {}
  for (const file of listCordisYamlFiles(profileDir)) {
    const name = basename(file)
    const text = readFileSync(file, 'utf8')
    cordis[name] = text
    writeFileSync(join(metaDir, name), text, 'utf8')
    files[name] = true
  }

  const installed = join(profileDir, 'node_modules', packageName)
  const link = readLinkTarget(installed)
  let packageBackup = null
  let hadPackage = false
  if (existsSync(installed) || link.symlink) {
    hadPackage = true
    const source = existsSync(installed) ? safeReal(installed) : link.target
    if (source && existsSync(source)) {
      packageBackup = join(backupRoot, 'package')
      copyPath(source, packageBackup)
    }
  }

  const snapshot = {
    profileDir,
    packageName,
    backupRoot,
    files,
    cordis,
    hadPackage,
    packageBackup,
    packageWasSymlink: link.symlink,
    packageLinkTarget: link.target,
  }
  writeFileSync(join(backupRoot, 'snapshot.json'), JSON.stringify({
    profileDir,
    packageName,
    hadPackage,
    packageWasSymlink: link.symlink,
    files: Object.keys(files),
    cordis: Object.keys(cordis),
  }, null, 2) + '\n')
  return snapshot
}

function restoreFileFromBackup(snapshot, name) {
  const src = join(snapshot.backupRoot, 'meta', name)
  const dest = join(snapshot.profileDir, name)
  if (!existsSync(src)) {
    if (existsSync(dest) && snapshot.files[name]) rmSync(dest, { force: true })
    return
  }
  copyPath(src, dest)
}

/** 把 profile 恢复到 snapshotProfileInstall 时的状态。 */
export function restoreProfileInstall(snapshot) {
  if (!snapshot?.profileDir) throw new Error('缺少安装快照，无法回滚')
  const errors = []
  for (const name of PROFILE_META_FILES) {
    try { restoreFileFromBackup(snapshot, name) } catch (error) {
      errors.push(`${name}: ${error.message}`)
    }
  }
  for (const name of Object.keys(snapshot.cordis || {})) {
    try {
      writeFileSync(join(snapshot.profileDir, name), snapshot.cordis[name], 'utf8')
    } catch (error) {
      errors.push(`${name}: ${error.message}`)
    }
  }

  const dest = join(snapshot.profileDir, 'node_modules', snapshot.packageName)
  try {
    if (snapshot.hadPackage && snapshot.packageBackup && existsSync(snapshot.packageBackup)) {
      rmSync(dest, { recursive: true, force: true })
      mkdirSync(dirname(dest), { recursive: true })
      copyPath(snapshot.packageBackup, dest)
    } else if (!snapshot.hadPackage && existsSync(dest)) {
      rmSync(dest, { recursive: true, force: true })
    }
  } catch (error) {
    errors.push(`node_modules/${snapshot.packageName}: ${error.message}`)
  }

  if (errors.length) {
    throw new Error(`回滚未完全成功：${errors.join('；')}`)
  }
  return { ok: true }
}

function headerName(block) {
  return block.subarray(0, 100).toString('utf8').replace(/\0.*$/, '')
}

function tarString(block, start, length) {
  return block.subarray(start, start + length).toString('utf8').replace(/\0.*$/, '')
}

/** 解开 npm tarball（package/ 前缀）到 destDir，拒绝路径穿越。 */
export function extractNpmTarball(buffer, destDir) {
  const tar = gunzipSync(buffer)
  mkdirSync(destDir, { recursive: true })
  let offset = 0
  let longName = null
  const written = []
  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512)
    if (header.every((byte) => byte === 0)) break
    let name = headerName(header)
    const prefix = tarString(header, 345, 155)
    if (prefix) name = `${prefix}/${name}`
    const size = parseInt(tarString(header, 124, 12).trim(), 8)
    if (!Number.isFinite(size) || size < 0) throw new Error('tarball 头无效')
    const type = header[156]
    offset += 512
    const data = tar.subarray(offset, offset + size)
    offset += Math.ceil(size / 512) * 512
    if (type === 0x4c) {
      longName = data.toString('utf8').replace(/\0.*$/, '')
      continue
    }
    if (longName) {
      name = longName
      longName = null
    }
    const normalized = name.replace(/\\/g, '/').replace(/^\.\//, '')
    if (!normalized || normalized.endsWith('/')) {
      if (normalized) mkdirSync(join(destDir, normalized), { recursive: true })
      continue
    }
    const target = resolve(destDir, normalized)
    if (!isInside(destDir, target)) throw new Error(`tarball 含非法路径：${name}`)
    if (type === 0x35) {
      mkdirSync(target, { recursive: true })
      continue
    }
    if (type !== 0 && type !== 0x30 && type !== 0x20) continue
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, data)
    written.push(relative(destDir, target))
  }
  return written
}

async function nodeCheck(file) {
  await execFileAsync(process.execPath, ['--check', file], {
    timeout: 15_000,
    windowsHide: true,
  })
}

async function nodeImport(file) {
  const href = pathToFileURL(file).href
  await execFileAsync(process.execPath, ['--input-type=module', '-e', `await import(${JSON.stringify(href)})`], {
    timeout: 20_000,
    windowsHide: true,
    env: { ...process.env, DSH_WORKBENCH_UPDATE_VERIFY: '1' },
  })
}

/**
 * 校验已解开的插件目录：package.json 可读、lib/index.mjs 存在且语法正确，
 * 需要时再在子进程里 import，避免坏模块拖垮当前宿主。
 */
export async function verifyPluginPackage(root, {
  expectedName,
  expectedVersion,
  importCheck = true,
} = {}) {
  const pkgFile = join(root, 'package.json')
  if (!existsSync(pkgFile)) throw new Error(`安装结果缺少 package.json：${root}`)
  let pkg
  try {
    pkg = JSON.parse(readFileSync(pkgFile, 'utf8'))
  } catch (error) {
    throw new Error(`package.json 无法解析：${error.message}`)
  }
  if (expectedName && pkg.name !== expectedName) {
    throw new Error(`包名不符：${pkg.name || '(空)'} ≠ ${expectedName}`)
  }
  if (expectedVersion && pkg.version !== expectedVersion) {
    throw new Error(`版本不符：${pkg.version || '(空)'} ≠ ${expectedVersion}`)
  }
  const entry = join(root, 'lib', 'index.mjs')
  if (!existsSync(entry)) throw new Error(`安装结果缺少 lib/index.mjs：${root}`)
  const st = statSync(entry)
  if (!st.isFile() || st.size < 1) throw new Error('lib/index.mjs 为空')
  try {
    await nodeCheck(entry)
  } catch (error) {
    throw new Error(`lib/index.mjs 语法无效：${error.stderr || error.message}`)
  }
  if (importCheck) {
    try {
      await nodeImport(entry)
    } catch (error) {
      const detail = String(error.stderr || error.message || error).trim().split('\n').slice(-4).join(' ')
      throw new Error(`lib/index.mjs 无法导入：${detail}`)
    }
  }
  return { name: pkg.name, version: pkg.version, root }
}

export async function verifyPackedUpdateTarball(tgzPath, opts = {}) {
  const scratch = mkdtempSync(join(tmpdir(), 'dsh-upd-pack-'))
  try {
    extractNpmTarball(readFileSync(tgzPath), scratch)
    const root = existsSync(join(scratch, 'package', 'package.json'))
      ? join(scratch, 'package')
      : scratch
    return await verifyPluginPackage(root, opts)
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}

export function installedPackageRoot(profileDir, packageName) {
  return join(profileDir, 'node_modules', packageName)
}

/**
 * 在官方安装命令外包一层事务：先备份，失败或校验失败则恢复旧安装与 cordis YAML。
 * 安装成功但 cordis 被清空时只恢复配置，保留已通过校验的新包。
 */
export async function runTransactionalProfileUpdate({
  profileDir,
  packageName,
  backupRoot,
  expectedName = packageName,
  expectedVersion,
  installFn,
  verifyInstalled = true,
  importCheck = true,
} = {}) {
  if (typeof installFn !== 'function') throw new Error('缺少安装函数')
  backupCordisYamlFiles(profileDir, { reason: 'pre-update' })
  const snapshot = snapshotProfileInstall({ profileDir, packageName, backupRoot })
  let installError = null
  try {
    await installFn()
  } catch (error) {
    installError = error
  }

  const installedRoot = installedPackageRoot(profileDir, packageName)
  let verifyError = null
  if (!installError && verifyInstalled) {
    try {
      await verifyPluginPackage(installedRoot, {
        expectedName,
        expectedVersion,
        importCheck,
      })
    } catch (error) {
      verifyError = error
    }
  }

  if (installError || verifyError) {
    try {
      restoreProfileInstall(snapshot)
    } catch (restoreError) {
      const cause = installError || verifyError
      throw new Error(`${cause.message}；并且回滚失败：${restoreError.message}`)
    }
    const cause = installError || verifyError
    throw Object.assign(
      new Error(`${cause.message}。已恢复更新前的可用安装，宿主配置未被留下半装包。`),
      { cause, rolledBack: true },
    )
  }

  const restoredCordis = protectCordisYamlFiles(profileDir, snapshot.cordis)
  return { ok: true, snapshot, restoredCordis }
}

export const __test = {
  stampNow,
  CORDIS_YAML_RE,
  PROFILE_META_FILES,
}
