import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs'
import { join } from 'node:path'

export function packageContractProblems(pkg) {
  const problems = []
  const production = [...Object.keys(pkg.dependencies || {}), ...Object.keys(pkg.optionalDependencies || {}),
    ...(Array.isArray(pkg.bundledDependencies) ? pkg.bundledDependencies : Object.keys(pkg.bundledDependencies || {}))]
  if (production.some((name) => name.startsWith('@deepseek-ai/'))) problems.push('DSH host packages must not be production dependencies')
  if (production.includes('@wsz987/channel-qq')) problems.push('channel-qq is bundled; keep its source package in devDependencies')
  const d = pkg.disclosure
  if (!d || typeof d.cloud !== 'boolean') problems.push('disclosure.cloud must be a boolean')
  if (!Array.isArray(d?.network) || (d.cloud && !d.network.length)) problems.push('disclosure.network must list cloud endpoints')
  if (!Array.isArray(d?.apiKeys) || !d.apiKeys.length || d.apiKeys.some((key) => !key.storage || !(key.env || key.source))) problems.push('disclosure.apiKeys must describe credential sources and storage')
  for (const key of ['network', 'filesystem', 'environment', 'processes']) {
    if (typeof d?.permissions?.[key] !== 'string' || !d.permissions[key].trim()) problems.push(`disclosure.permissions.${key} is required`)
  }
  if (!['none', 'session', 'server'].includes(d?.retention)) problems.push('disclosure.retention must state the retention scope')
  if (typeof d?.offlineMode !== 'boolean' || !d.details) problems.push('disclosure must explain offline mode and provider-dependent behavior')
  return problems
}

// Inspect physical installs, including nested dependencies and pnpm stores.
// Real paths prevent cycles through package-manager links.
export function installedHostPackages(nodeModules) {
  const seen = new Set(), found = []
  function visit(directory) {
    if (!existsSync(directory)) return
    const real = realpathSync(directory)
    if (seen.has(real)) return
    seen.add(real)
    const manifest = join(directory, 'package.json')
    if (existsSync(manifest)) {
      const pkg = JSON.parse(readFileSync(manifest, 'utf8'))
      if (pkg.name?.startsWith('@deepseek-ai/')) found.push({ name: pkg.name, version: pkg.version, path: directory })
      visit(join(directory, 'node_modules'))
      return
    }
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (entry.name === '.bin' || (!entry.isDirectory() && !entry.isSymbolicLink())) continue
      visit(join(directory, entry.name))
    }
  }
  visit(nodeModules)
  return found
}
