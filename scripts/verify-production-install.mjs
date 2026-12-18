// Install the actual tarball without lifecycle scripts, then inspect its complete
// production tree. No DSH profile or existing installation is touched.
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { installedHostPackages, packageContractProblems } from './package-contract.mjs'

const tarball = resolve(process.argv[2] || '')
if (!process.argv[2] || !existsSync(tarball)) throw new Error('usage: node scripts/verify-production-install.mjs <tarball> [report.json]')
const directory = mkdtempSync(join(tmpdir(), 'dsw-production-'))
process.env.DSH_HOME = join(directory, 'home')
process.env.DSH_WORKBENCH_DATA_DIR = join(directory, 'data')
process.env.DSH_WORKBENCH_LOCAL_COMPONENTS_DIR = join(directory, 'local-components')
mkdirSync(process.env.DSH_WORKBENCH_LOCAL_COMPONENTS_DIR)
writeFileSync(join(directory, 'package.json'), JSON.stringify({ name: 'dsw-production-verification', version: '1.0.0', private: true }))
const npmCli = [process.env.npm_execpath,
  join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  resolve(dirname(process.execPath), '../lib/node_modules/npm/bin/npm-cli.js'),
].find((path) => path && existsSync(path))
if (!npmCli) throw new Error('npm CLI not found; run through npm run verify:production')
execFileSync(process.execPath, [npmCli, 'install', tarball, '--ignore-scripts', '--omit=dev', '--no-audit', '--no-fund'], { cwd: directory, stdio: 'pipe' })
const pkgRoot = join(directory, 'node_modules', 'dsh-work-components')
const pkg = JSON.parse(readFileSync(join(pkgRoot, 'package.json'), 'utf8'))
const problems = packageContractProblems(pkg)
const hostPackages = installedHostPackages(join(directory, 'node_modules'))
if (hostPackages.length) problems.push('production tree installs DSH host packages: ' + hostPackages.map((p) => p.name).join(', '))
for (const entry of ['lib/index.mjs', 'lib/channel-qq.mjs', 'lib/channel-telegram.mjs']) {
  try { await import(pathToFileURL(join(pkgRoot, entry)).href) }
  catch (error) { problems.push(`${entry} failed to load without devDependencies: ${error.message}`) }
}
try {
  const { Config } = await import(pathToFileURL(join(pkgRoot, 'lib/index.mjs')).href)
  const defaults = Config({})
  for (const key of ['immersivePresets', 'immersiveHelperPreset', 'telegramOwnerId', 'qqOwnerOpenId',
    'telegramPreset', 'telegramGroupPreset', 'qqPreset', 'crossSessionOwnerTelegramIds',
    'crossSessionOwnerQqOpenIds', 'crossSessionPresets', 'crossSessionAliases']) {
    if (defaults[key] !== '') problems.push('personalization default must be empty: ' + key)
  }
  if (defaults.crossSessionMemoryEnabled !== false || defaults.immersiveEnabled !== false) problems.push('memory/helper features must be opt-in')
  if (!Array.isArray(defaults.chatroomSeats) || defaults.chatroomSeats.length) problems.push('default seat pool must be empty')
} catch (error) { problems.push('published default-settings check failed: ' + error.message) }
const report = { status: problems.length ? 'fail' : 'pass', version: pkg.version, tarball, directory, hostPackages, problems }
if (process.argv[3]) writeFileSync(resolve(process.argv[3]), JSON.stringify(report, null, 2) + '\n')
console.log(JSON.stringify(report, null, 2))
if (problems.length) process.exitCode = 1
