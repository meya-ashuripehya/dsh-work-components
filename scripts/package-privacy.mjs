import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'

// Fingerprints avoid putting the removed personal identifiers back in source.
const removedIdentifiers = new Set([
  '6b52379a1c4e4c5d08395867d74b2a17cf5e9ebb7e0a47bbf1e178cec7f076af',
  '8cd7717650c80fc5b76a89dd8d9636b73b1eaf65229c789e58f5fa474ca63108',
  '9107eddb94e92a36a3aac5d2e97fc2bc195e1dd0c5b88644c46414882b4cefb6',
  'c8d76ab34bca24d7947681ca095f54313f4706f5954810c149ff4303a62ff9d1',
  'b76efc5b0b0facd3edcab7a3278e5d72e399990203bbd546f6513584b1bf2838',
  '0ef3eaa3357ee22c22aee98ad1cfc67215bc99c63858694d1480ed93dfffad4a',
  '79ae29a496e800def8c34f980c82c92b03aed24e99c4d4b1180c0022b4cc12a1',
])

export function packagePrivacyProblems(root) {
  const problems = []
  function visit(directory) {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const file = join(directory, entry.name)
      const rel = relative(root, file).replaceAll('\\', '/')
      if (entry.isSymbolicLink()) { problems.push(`privacy: unexpected symlink ${rel}`); continue }
      if (entry.isDirectory()) { visit(file); continue }
      if (/(?:^|\/)(?:\.env(?:\..*)?|settings\.json|bindings\.json|\.credentials[^/]*|[^/]+\.(?:pem|key|p12|pfx|sqlite|jsonl|log))$/i.test(rel)) {
        problems.push(`privacy: unexpected user data or credential file ${rel}`)
      }
      const bytes = readFileSync(file)
      if (bytes.subarray(0, 8192).includes(0)) continue
      const text = bytes.toString('utf8')
      if (/本机显卡快照[（(:]|本机 RTX\s+\d/i.test(text)) problems.push(`privacy: bundled machine hardware snapshot in ${rel}`)
      const identifiers = new Set((text.match(/[A-Za-z0-9_-]+/g) || []).map((value) => value.toLowerCase()))
      if ([...identifiers].some((value) => removedIdentifiers.has(createHash('sha256').update(value).digest('hex')))) {
        problems.push(`privacy: removed personal identifier reappeared in ${rel}`)
      }
      if (/-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----|\b(?:gh[pousr]_[A-Za-z0-9]{25,}|github_pat_[A-Za-z0-9_]{30,}|sk-[A-Za-z0-9_-]{20,}|\d{8,12}:[A-Za-z0-9_-]{30,})/.test(text)) {
        problems.push(`privacy: credential pattern in ${rel}`)
      }
      if (/\b[A-Z]:[\\/]+(?:TRIX[\\/]|Users[\\/]+\d{4,}[\\/])/i.test(text)) {
        problems.push(`privacy: personal machine path in ${rel}`)
      }
    }
  }
  visit(root)
  return problems
}
