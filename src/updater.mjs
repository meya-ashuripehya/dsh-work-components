/**
 * 插件自更新：检测与应用。
 *
 * 安装类型：
 *  - git：profile 以 link:/file: 指向本仓库检出 → git fetch + 与 origin/main 比较；
 *    应用：拒绝脏工作区；git pull --ff-only →（锁文件或清单变了才 npm install，
 *    且不覆盖已安装的 @deepseek-ai 包）→ npm run build。
 *  - npm：已发布包 → 查 registry dist-tags.latest；应用：下载 tarball（字节进度）后经官方
 *    `dsh plugin --profile <name> add <tarball>` 写入 profile（绝不手改 profile package.json）。
 *    安装前校验包内容并备份当前安装与 cordis YAML；命令失败或新包不完整时回滚。
 *
 * 两种应用完成后均需重启 DeepSeek Harness 才能让已加载的服务端代码生效；client.js 重开设置页即可。
 * 状态落在 dataDir()/update-state.json（上次检查日、忽略版本、进行中的任务）。
 */
import { createHash } from 'node:crypto'
import { execFile, spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { dataDir, PACKAGE_ID, pluginRoot, dshHome } from './tools.mjs'
import { stageVerifiedNpmUpdate } from './update-integrity.mjs'
import {
  runTransactionalProfileUpdate,
  verifyPackedUpdateTarball,
  verifyPluginPackage,
} from './update-safety.mjs'

const execFileAsync = promisify(execFile)
const STATE_FILE = 'update-state.json'
const STAGING_DIR = 'update-staging'
const REMOTE_REF = 'origin/main'
const PACKAGE_NAME = PACKAGE_ID
const DSH_SCOPE = '@deepseek-ai'
const DWELL_OK = true // exported for tests via helpers

/** 锁文件或 package.json 变了才需要重装。内容相同则跳过，避免 npm 把已对齐宿主的依赖装回锁文件里的旧版本。 */
export function gitDepsChanged(before, after) {
  if (!before || !after) return true
  return before.lock !== after.lock || before.manifest !== after.manifest
}

function fileDigest(path) {
  if (!existsSync(path)) return null
  return createHash('sha256').update(readFileSync(path)).digest('hex')
}

function dependencySnapshot(root) {
  return {
    lock: fileDigest(join(root, 'package-lock.json')),
    manifest: fileDigest(join(root, 'package.json')),
  }
}

/** 把已安装的 @deepseek-ai 整目录移走。npm install 会按锁文件把这些包换成 registry 上的旧版本。 */
export function parkInstalledScope(root, scope = DSH_SCOPE) {
  const from = join(root, 'node_modules', scope)
  if (!existsSync(from)) return null
  const park = join(root, 'node_modules', `.updater-keep-${scope.replace(/[^\w.-]+/g, '_')}-${Date.now()}`)
  renameSync(from, park)
  return park
}

/** 删掉 npm 刚写下的同名目录，把挪走的原目录放回去。 */
export function restoreInstalledScope(root, park, scope = DSH_SCOPE) {
  if (!park || !existsSync(park)) return
  const dest = join(root, 'node_modules', scope)
  rmSync(dest, { recursive: true, force: true })
  renameSync(park, dest)
}

export function localDateKey(d = new Date()) {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function compareSemver(a, b) {
  const pa = String(a || '0').replace(/^v/i, '').split(/[.-]/).map((x) => (/^\d+$/.test(x) ? Number(x) : x))
  const pb = String(b || '0').replace(/^v/i, '').split(/[.-]/).map((x) => (/^\d+$/.test(x) ? Number(x) : x))
  const n = Math.max(pa.length, pb.length)
  for (let i = 0; i < n; i++) {
    const x = pa[i] ?? 0
    const y = pb[i] ?? 0
    if (typeof x === 'number' && typeof y === 'number') {
      if (x !== y) return x < y ? -1 : 1
      continue
    }
    const sx = String(x)
    const sy = String(y)
    if (sx !== sy) return sx < sy ? -1 : 1
  }
  return 0
}

/**
 * 启动时是否自动检查更新。
 * 默认开启；settings.autoUpdateCheckEnabled === false 时跳过。手动「检查更新」走 force，不受此开关限制。
 * 不再按本地日期去重。保留函数供测试与兼容调用。
 */
export function shouldAutoCheck(_state, _today = localDateKey(), cfg = {}) {
  if (cfg && cfg.autoUpdateCheckEnabled === false) return false
  return true
}

export function shouldPromptUpdate(info, state) {
  if (!info || !info.updateAvailable) return false
  const ver = info.latestVersion || info.targetVersion
  if (!ver) return false
  if (state && state.ignoredVersion && state.ignoredVersion === ver) return false
  return true
}

function statePath() {
  return join(dataDir(), STATE_FILE)
}

export function loadUpdateState() {
  try {
    const raw = JSON.parse(readFileSync(statePath(), 'utf8'))
    return {
      lastCheckDate: typeof raw.lastCheckDate === 'string' ? raw.lastCheckDate : null,
      ignoredVersion: typeof raw.ignoredVersion === 'string' ? raw.ignoredVersion : null,
      job: raw.job && typeof raw.job === 'object' ? raw.job : null,
    }
  } catch {
    return { lastCheckDate: null, ignoredVersion: null, job: null }
  }
}

export function saveUpdateState(next) {
  const dir = dataDir()
  mkdirSync(dir, { recursive: true })
  const cur = loadUpdateState()
  const merged = {
    lastCheckDate: next.lastCheckDate !== undefined ? next.lastCheckDate : cur.lastCheckDate,
    ignoredVersion: next.ignoredVersion !== undefined ? next.ignoredVersion : cur.ignoredVersion,
    job: next.job !== undefined ? next.job : cur.job,
  }
  writeFileSync(statePath(), JSON.stringify(merged, null, 2) + '\n', 'utf8')
  return merged
}

export function readPackageVersion(root = pluginRoot()) {
  try {
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
    return String(pkg.version || '')
  } catch {
    return ''
  }
}

function safeReal(p) {
  try { return realpathSync(p) } catch { try { return resolve(p) } catch { return p } }
}

/** 找出 profile 中以 link:/file: 或已安装包指向本插件根目录的条目。 */
export function findProfileBinding(root = pluginRoot()) {
  const profilesDir = join(dshHome(), 'profiles')
  if (!existsSync(profilesDir)) return null
  const want = safeReal(root)
  let names = []
  try { names = readdirSync(profilesDir) } catch { return null }
  for (const name of names) {
    const profileDir = join(profilesDir, name)
    let st
    try { st = statSync(profileDir) } catch { continue }
    if (!st.isDirectory()) continue
    const pkgFile = join(profileDir, 'package.json')
    if (!existsSync(pkgFile)) continue
    let dep = null
    try {
      const pkg = JSON.parse(readFileSync(pkgFile, 'utf8'))
      dep = pkg.dependencies?.[PACKAGE_NAME] || pkg.devDependencies?.[PACKAGE_NAME] || null
    } catch { /* ignore */ }
    const nm = join(profileDir, 'node_modules', PACKAGE_NAME)
    let pointsHere = false
    if (existsSync(nm)) {
      try { pointsHere = safeReal(nm) === want } catch { pointsHere = false }
    }
    const isLinkSpec = typeof dep === 'string' && /^(link:|file:)/i.test(dep)
    if (pointsHere || isLinkSpec) {
      return {
        profile: name,
        profileDir,
        dependency: dep,
        linked: isLinkSpec || pointsHere,
      }
    }
  }
  return null
}

export function detectInstallKind(root = pluginRoot()) {
  const binding = findProfileBinding(root)
  const hasGit = existsSync(join(root, '.git'))
  if (hasGit && (binding?.linked || !binding)) {
    // 有 .git：优先视为 git 检出（含未挂进 profile 的开发目录）。
    // 若 profile 明确是 registry 版本且 node_modules 不是 link，则仍算 npm。
    if (binding && !binding.linked && binding.dependency && !/^(link:|file:)/i.test(binding.dependency)) {
      return { kind: 'npm', binding, root, currentVersion: readPackageVersion(root) }
    }
    return { kind: 'git', binding, root, currentVersion: readPackageVersion(root) }
  }
  return { kind: 'npm', binding, root, currentVersion: readPackageVersion(root) }
}

function gitEnv() {
  return { ...process.env, GIT_TERMINAL_PROMPT: '0', LANG: 'C' }
}

async function git(root, args, opts = {}) {
  const { stdout, stderr } = await execFileAsync('git', args, {
    cwd: root,
    env: gitEnv(),
    windowsHide: true,
    maxBuffer: 8 * 1024 * 1024,
    timeout: opts.timeout ?? 120_000,
  })
  return { stdout: String(stdout || ''), stderr: String(stderr || '') }
}

/**
 * 工作区是否有会挡住自动更新的已跟踪改动（暂存或未暂存）。
 * 只看已跟踪文件：--untracked-files=no 让开发笔记、tmp、本地生成的样本/缓存不参与判断。
 * git pull --ff-only 本身不会覆盖未跟踪文件（真撞上同名新文件时 git 会拒绝并报错），
 * 失败回滚用的 git reset --hard 也只动已跟踪内容，所以未跟踪文件不需要拦更新。
 */
export async function gitIsDirty(root) {
  const { stdout } = await git(root, ['status', '--porcelain', '--untracked-files=no'])
  return stdout.trim().length > 0
}

export async function gitCompareToOriginMain(root, { fetch = true } = {}) {
  let fetchError = null
  if (fetch) {
    try {
      await git(root, ['fetch', '--quiet', 'origin', 'main'], { timeout: 180_000 })
    } catch (error) {
      fetchError = formalGitError(error)
    }
  }
  let head = ''
  let remote = ''
  let subject = ''
  try {
    head = (await git(root, ['rev-parse', 'HEAD'])).stdout.trim()
    remote = (await git(root, ['rev-parse', REMOTE_REF])).stdout.trim()
    subject = (await git(root, ['log', '-1', '--format=%s', REMOTE_REF])).stdout.trim()
  } catch (error) {
    throw new Error(fetchError || formalGitError(error) || '无法读取 git 引用。')
  }
  let ahead = 0
  let behind = 0
  try {
    const counts = (await git(root, ['rev-list', '--left-right', '--count', `HEAD...${REMOTE_REF}`])).stdout.trim()
    const m = counts.match(/^(\d+)\s+(\d+)$/)
    if (m) { ahead = Number(m[1]); behind = Number(m[2]) }
  } catch { /* ignore */ }
  return {
    head: head.slice(0, 12),
    remote: remote.slice(0, 12),
    ahead,
    behind,
    latestSubject: subject,
    fetchError,
    updateAvailable: behind > 0,
  }
}

function formalGitError(error) {
  const msg = String(error?.stderr || error?.message || error || '')
  if (/403|Authentication failed|could not read Username/i.test(msg)) {
    return '无法访问远程仓库（认证失败或权限不足）。请检查本机 git 凭据后重试。'
  }
  if (/unable to access|Could not resolve host|timed out|Failed to connect/i.test(msg)) {
    return '无法连接远程仓库。请检查网络或代理后重试。'
  }
  if (/not a git repository/i.test(msg)) return '当前安装目录不是 git 仓库。'
  const line = msg.trim().split('\n').filter(Boolean).pop() || msg
  return line.slice(0, 200)
}

export async function queryNpmLatest(registry, opts = {}) {
  const base = String(registry || '').trim().replace(/\/$/, '') || 'https://registry.npmjs.org'
  const url = `${base}/${encodeURIComponent(PACKAGE_NAME).replace(/%40/g, '@')}`
  const headers = { accept: 'application/json', 'user-agent': 'dsh-work-components-updater' }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), opts.timeout ?? 30_000)
  try {
    const res = await fetch(url, { headers, signal: controller.signal })
    if (!res.ok) throw new Error(`npm 仓库返回 HTTP ${res.status}`)
    const body = await res.json()
    const latest = body?.['dist-tags']?.latest
    if (!latest) throw new Error('npm 仓库未提供 dist-tags.latest')
    const meta = body.versions?.[latest] || {}
    const tarball = meta.dist?.tarball || null
    const shasum = meta.dist?.shasum || null
    return { latest, tarball, shasum, registry: base }
  } finally {
    clearTimeout(timer)
  }
}

export async function checkForUpdate({ force = false, cfg = {}, now = new Date() } = {}) {
  const state = loadUpdateState()
  const today = localDateKey(now)
  const install = detectInstallKind()
  const currentVersion = install.currentVersion || readPackageVersion()

  if (!force && !shouldAutoCheck(state, today, cfg)) {
    return {
      ok: true,
      skipped: true,
      reason: cfg && cfg.autoUpdateCheckEnabled === false ? 'auto-check-disabled' : 'already-checked-today',
      currentVersion,
      installKind: install.kind,
      lastCheckDate: state.lastCheckDate,
      ignoredVersion: state.ignoredVersion,
    }
  }

  let result
  try {
    if (install.kind === 'git') {
      const cmp = await gitCompareToOriginMain(install.root, { fetch: true })
      const dirty = await gitIsDirty(install.root).catch(() => false)
      result = {
        ok: true,
        skipped: false,
        installKind: 'git',
        currentVersion,
        latestVersion: cmp.updateAvailable ? `${currentVersion}+${cmp.behind}` : currentVersion,
        targetVersion: cmp.remote,
        updateAvailable: cmp.updateAvailable,
        ahead: cmp.ahead,
        behind: cmp.behind,
        latestSubject: cmp.latestSubject,
        head: cmp.head,
        remote: cmp.remote,
        dirty,
        fetchError: cmp.fetchError || null,
        profile: install.binding?.profile || null,
        message: cmp.fetchError
          ? cmp.fetchError
          : cmp.updateAvailable
            ? `发现 ${cmp.behind} 个新提交（${REMOTE_REF}：${cmp.latestSubject || cmp.remote}）`
            : '已是最新版本',
      }
      // 展示用版本号：git 场景用提交说明，客户端按钮区显示 latestVersion 文本
      if (cmp.updateAvailable) {
        result.latestVersion = cmp.remote
        result.displayVersion = cmp.latestSubject ? `${cmp.remote}（${cmp.latestSubject}）` : cmp.remote
      } else {
        result.displayVersion = currentVersion
      }
    } else {
      const reg = cfg.npmRegistry || process.env.npm_config_registry || ''
      const npm = await queryNpmLatest(reg)
      const cmp = compareSemver(currentVersion, npm.latest)
      result = {
        ok: true,
        skipped: false,
        installKind: 'npm',
        currentVersion,
        latestVersion: npm.latest,
        displayVersion: npm.latest,
        targetVersion: npm.latest,
        updateAvailable: cmp < 0,
        tarball: npm.tarball,
        registry: npm.registry,
        profile: install.binding?.profile || null,
        message: cmp < 0
          ? `发现新版本 ${npm.latest}（当前 ${currentVersion || '未知'}）`
          : '已是最新版本',
      }
    }
  } catch (error) {
    saveUpdateState({ lastCheckDate: today })
    return {
      ok: false,
      skipped: false,
      error: String(error?.message || error),
      currentVersion,
      installKind: install.kind,
      lastCheckDate: today,
      ignoredVersion: state.ignoredVersion,
    }
  }

  saveUpdateState({ lastCheckDate: today })
  const ignored = result.updateAvailable && state.ignoredVersion
    && (state.ignoredVersion === result.latestVersion || state.ignoredVersion === result.targetVersion)
  return {
    ...result,
    lastCheckDate: today,
    ignoredVersion: state.ignoredVersion,
    ignored: !!ignored,
    prompt: shouldPromptUpdate(result, state),
  }
}

export function ignoreVersion(version) {
  const v = String(version || '').trim()
  if (!v) throw Object.assign(new Error('缺少要忽略的版本号'), { status: 400 })
  const state = saveUpdateState({ ignoredVersion: v })
  return { ok: true, ignoredVersion: state.ignoredVersion }
}

function setJob(patch) {
  const state = loadUpdateState()
  const job = { ...(state.job || {}), ...patch, updatedAt: Date.now() }
  saveUpdateState({ job })
  return job
}

export function getUpdateJob() {
  return loadUpdateState().job
}

function findDshCmd() {
  const candidates = []
  if (process.execPath) {
    const base = dirname(process.execPath)
    candidates.push(join(base, 'resources', 'runtime', 'cli', 'bin', 'dsh.cmd'))
    candidates.push(join(base, 'resources', 'runtime', 'cli', 'bin', 'dsh'))
  }
  const la = process.env.LOCALAPPDATA || ''
  if (la) {
    candidates.push(join(la, 'Programs', 'DeepSeek Harness', 'resources', 'runtime', 'cli', 'bin', 'dsh.cmd'))
  }
  const home = dshHome()
  // 偶发便携布局
  candidates.push(join(home, 'runtime', 'cli', 'bin', 'dsh.cmd'))
  for (const p of candidates) {
    if (p && existsSync(p)) return p
  }
  return null
}

/**
 * 找 npm：本插件 node_modules/npm（一般没有）→ 当前 node 旁的 npm-cli.js → PATH 上的 npm。
 * 旧实现直接用 node 跑 <root>/node_modules/npm/bin/npm-cli.js：文件不存在时 node 照样启动、以退出码 1 结束，
 * 不触发 'error'，于是永远走不到 PATH 回退，用户只看到「退出码 1」。
 */
function resolveNpmCommand(root) {
  const candidates = [
    join(root, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    join(dirname(process.execPath), '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  ]
  for (const cli of candidates) {
    if (existsSync(cli)) return { cmd: process.execPath, pre: [cli], shell: false, via: cli }
  }
  // Windows 上 .cmd 必须经 shell 启动（Node 安全修复后 spawn .cmd 不带 shell 会 EINVAL）。
  if (process.platform === 'win32') return { cmd: 'npm.cmd', pre: [], shell: true, via: 'PATH npm.cmd' }
  return { cmd: 'npm', pre: [], shell: false, via: 'PATH npm' }
}

/** 保留最后若干行输出，失败时拼进错误信息（去掉 ANSI、空行、npm 的 timing/verbose 噪声）。 */
function npmErrorTail(lines, max = 12) {
  const clean = lines
    .map((l) => String(l).replace(/\x1b\[[0-9;]*m/g, '').trim())
    .filter((l) => l && !/^npm (timing|verbose|http fetch)/i.test(l))
  const errs = clean.filter((l) => /^npm (err|error)|ERR!|ERESOLVE|EBUSY|EPERM|EACCES|ENOENT|ETARGET|E404|ECONNRESET|ETIMEDOUT|Cannot find module|peer dep/i.test(l))
  const pick = errs.length ? errs : clean
  return pick.slice(-max).join('\n')
}

/** 安装必须落在插件目录。宿主若带了 global / prefix / INIT_CWD，npm 会写到 profile 或全局目录，把那里的 DSH 包换掉。 */
export function npmEnv(root) {
  const env = {
    ...process.env,
    INIT_CWD: root,
    npm_config_progress: 'false',
    npm_config_fund: 'false',
    npm_config_audit: 'false',
    npm_config_update_notifier: 'false',
    npm_config_global: 'false',
  }
  delete env.npm_config_prefix
  delete env.npm_config_global_style
  delete env.PREFIX
  return env
}

async function runNpmInRoot(root, args, onLine) {
  const npm = resolveNpmCommand(root)
  const tail = []
  await new Promise((resolve, reject) => {
    let child
    try {
      child = spawn(npm.cmd, [...npm.pre, ...args], {
        cwd: root,
        env: npmEnv(root),
        windowsHide: true,
        shell: npm.shell,
        stdio: ['ignore', 'pipe', 'pipe'],
      })
    } catch (error) {
      return reject(Object.assign(new Error(`无法启动 npm（${npm.via}）：${error.message}`), { npmVia: npm.via }))
    }
    const take = (buf) => {
      String(buf).split(/\r?\n/).forEach((line) => {
        const t = line.trim()
        if (!t) return
        tail.push(t)
        if (tail.length > 200) tail.shift()
        if (onLine) onLine(t)
      })
    }
    child.stdout?.on('data', take)
    child.stderr?.on('data', take)
    child.on('error', (error) => reject(Object.assign(new Error(`无法启动 npm（${npm.via}）：${error.message}`), { npmVia: npm.via })))
    child.on('close', (code) => {
      if (code === 0) return resolve()
      const detail = npmErrorTail(tail)
      reject(Object.assign(
        new Error(`npm ${args.join(' ')} 退出码 ${code}${detail ? '\n' + detail : ''}`),
        { npmVia: npm.via, npmTail: detail, exitCode: code },
      ))
    })
  })
}

async function applyGitUpdate(install, report) {
  const root = install.root
  if (await gitIsDirty(root)) {
    throw Object.assign(
      new Error('工作区有未提交的更改，已拒绝自动更新。请先提交、贮藏或清理后再试。'),
      { status: 409, code: 'DIRTY' },
    )
  }
  const previousHead = (await git(root, ['rev-parse', 'HEAD'])).stdout.trim()
  const beforeDeps = dependencySnapshot(root)
  try {
    report({ state: 'running', step: '正在拉取 origin/main…', progress: 10, mode: 'determinate' })
    await git(root, ['pull', '--ff-only', 'origin', 'main'], { timeout: 300_000 })
    report({ step: '正在检查依赖…', progress: 45 })
    if (!gitDepsChanged(beforeDeps, dependencySnapshot(root))) {
      report({ step: '依赖清单未变化，保留已安装的 DSH 包', progress: 70 })
    } else if (existsSync(join(root, 'package-lock.json')) || existsSync(join(root, 'package.json'))) {
      report({ step: '正在安装依赖（保留已有的 @deepseek-ai 包）…', progress: 55 })
      let parked = null
      try {
        parked = parkInstalledScope(root)
      } catch (error) {
        throw new Error(`无法移开已安装的 @deepseek-ai 依赖，已停止更新，避免 npm install 覆盖它们：${error.message}`)
      }
      try {
        try {
          await runNpmInRoot(root, ['install', '--ignore-scripts', '--no-audit', '--no-fund'], (line) => {
            report({ step: `正在安装依赖… ${line.slice(0, 80)}`, progress: 60 })
          })
        } catch (first) {
          // 忽略 scripts 失败时再试普通 install；两次都失败时把第一次的错误也带上，便于判断真实原因。
          try {
            await runNpmInRoot(root, ['install', '--no-audit', '--no-fund'], (line) => {
              report({ step: `正在安装依赖… ${line.slice(0, 80)}`, progress: 62 })
            })
          } catch (second) {
            const firstTail = first?.npmTail ? `\n（首次 --ignore-scripts 尝试）\n${first.npmTail}` : ''
            throw Object.assign(new Error(`${second.message}${firstTail}`), { npmVia: second.npmVia, npmTail: second.npmTail })
          }
        }
      } finally {
        restoreInstalledScope(root, parked)
      }
    }
    report({ step: '正在构建…', progress: 80 })
    await runNpmInRoot(root, ['run', 'build'], (line) => {
      report({ step: `正在构建… ${line.slice(0, 80)}`, progress: 88 })
    })
    await verifyPluginPackage(root, { expectedName: PACKAGE_NAME, importCheck: true })
  } catch (error) {
    try {
      if (previousHead) await git(root, ['reset', '--hard', previousHead], { timeout: 60_000 })
    } catch (resetError) {
      throw new Error(`${error.message}；并且无法回到更新前的提交 ${previousHead.slice(0, 12)}：${resetError.message}`)
    }
    throw Object.assign(
      new Error(`${error.message}。已回到更新前的提交，工作区未留下半更新状态。`),
      { cause: error, rolledBack: true },
    )
  }
  report({
    state: 'done',
    step: '更新完成',
    progress: 100,
    message: '更新完成，重启 DeepSeek Harness 后生效',
    restartRequired: true,
  })
}

async function applyNpmUpdate(install, targetVersion, report) {
  const profile = install.binding?.profile
  if (!profile) {
    throw Object.assign(
      new Error('未找到挂载本插件的 DeepSeek Harness 配置档，无法通过官方 dsh 命令安装。'),
      { status: 409 },
    )
  }
  const dsh = findDshCmd()
  if (!dsh) {
    throw Object.assign(
      new Error('未找到官方 dsh.cmd（DeepSeek Harness 运行时）。请确认已安装 DeepSeek Harness。'),
      { status: 500 },
    )
  }
  const staging = join(dataDir(), STAGING_DIR)
  mkdirSync(staging, { recursive: true })
  report({ state: 'running', step: `正在核对 ${PACKAGE_NAME} 的精确版本…`, progress: 5, mode: 'determinate' })
  let staged
  try {
    staged = await stageVerifiedNpmUpdate({
      packageName: PACKAGE_NAME,
      targetVersion: targetVersion || undefined,
      destDir: staging,
      onProgress: (done, total) => {
        const pct = total > 0 ? Math.min(85, Math.round((done / total) * 80) + 5) : 40
        const mb = (n) => (n / 1048576).toFixed(1)
        report({
          step: total > 0
            ? `正在下载并校验：${mb(done)} / ${mb(total)} MiB`
            : `正在下载并校验：${mb(done)} MiB`,
          progress: pct,
        })
      },
    })
  } catch (error) {
    throw new Error(`更新包校验失败，未写入配置档：${error.message}`)
  }
  const dest = staged.dest
  const target = staged.meta?.version || targetVersion
  report({ step: '正在校验更新包内容…', progress: 86 })
  try {
    await verifyPackedUpdateTarball(dest, {
      expectedName: PACKAGE_NAME,
      expectedVersion: target || undefined,
      importCheck: true,
    })
  } catch (error) {
    throw new Error(`更新包内容校验失败，未写入配置档：${error.message}`)
  }
  const profileDir = install.binding?.profileDir
  if (!profileDir) {
    throw Object.assign(
      new Error('未找到挂载本插件的 DeepSeek Harness 配置档目录，无法在失败时回滚。'),
      { status: 409 },
    )
  }
  report({ step: '正在备份当前安装与 cordis 配置…', progress: 87 })
  const backupRoot = join(dataDir(), STAGING_DIR, `rollback-${Date.now()}`)
  mkdirSync(backupRoot, { recursive: true })
  report({ step: '正在通过官方 dsh 写入配置档…', progress: 88 })
  try {
    await runTransactionalProfileUpdate({
      profileDir,
      packageName: PACKAGE_NAME,
      backupRoot,
      expectedName: PACKAGE_NAME,
      expectedVersion: target || undefined,
      importCheck: true,
      installFn: () => runDshPluginAdd(dsh, profile, dest, report),
    })
  } finally {
    rmSync(backupRoot, { recursive: true, force: true })
  }
  report({
    state: 'done',
    step: '更新完成',
    progress: 100,
    message: '更新完成，重启 DeepSeek Harness 后生效',
    restartRequired: true,
  })
}

function runDshPluginAdd(dsh, profile, dest, report) {
  // Official path: dsh plugin --profile <name> add <tarball>
  return new Promise((resolve, reject) => {
    // On Windows dsh.cmd needs shell or cmd /c
    const child = spawn(process.platform === 'win32' ? 'cmd.exe' : dsh,
      process.platform === 'win32' ? ['/c', dsh, 'plugin', '--profile', profile, 'add', dest] : ['plugin', '--profile', profile, 'add', dest],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: process.env })
    let err = ''
    child.stdout?.on('data', (b) => report({ step: `正在安装：${String(b).trim().slice(0, 80)}` }))
    child.stderr?.on('data', (b) => { err += String(b); report({ step: `正在安装：${String(b).trim().slice(0, 80)}` }) })
    child.on('error', reject)
    child.on('close', (code) => {
      if (code === 0) resolve()
      else reject(new Error(`dsh plugin add 失败（退出码 ${code}）${err ? '：' + err.trim().slice(0, 180) : ''}`))
    })
  })
}

let _applyChain = Promise.resolve()

export function startApplyUpdate({ targetVersion } = {}) {
  const existing = getUpdateJob()
  if (existing && (existing.state === 'running' || existing.state === 'queued')) {
    return { ok: true, job: existing, already: true }
  }
  const job0 = setJob({
    id: `upd-${Date.now()}`,
    state: 'queued',
    step: '排队中…',
    progress: 0,
    mode: 'indeterminate',
    message: null,
    error: null,
    restartRequired: false,
    startedAt: Date.now(),
    finishedAt: null,
  })
  _applyChain = _applyChain.then(async () => {
    const report = (patch) => setJob({ ...patch, state: patch.state || 'running' })
    try {
      report({ state: 'running', step: '开始更新…', progress: 1 })
      const install = detectInstallKind()
      if (install.kind === 'git') await applyGitUpdate(install, report)
      else await applyNpmUpdate(install, targetVersion, report)
      const job = getUpdateJob()
      setJob({ ...job, finishedAt: Date.now() })
    } catch (error) {
      setJob({
        state: 'error',
        step: '更新失败',
        progress: 0,
        mode: 'none',
        error: String(error?.message || error),
        message: String(error?.message || error),
        finishedAt: Date.now(),
      })
    }
  })
  return { ok: true, job: job0, already: false }
}

export const __test = {
  localDateKey,
  resolveNpmCommand,
  npmErrorTail,
  runNpmInRoot,
  compareSemver,
  shouldAutoCheck,
  shouldPromptUpdate,
  runDshPluginAdd,
  DWELL_OK,
}
