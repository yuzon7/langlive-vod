import { execFileSync } from 'child_process'
import { basename } from 'path'
import { fileURLToPath } from 'url'

const BLOCKED_PATH_RULES = [
  { name: 'Environment file (.env)', test: (p) => /(^|\/)\.env(\..+)?$/i.test(p) && !/(^|\/)\.env\.example$/i.test(p) },
  { name: 'Private key / certificate', test: (p) => /\.(pem|key|p12|pfx|jks|ppk)$/i.test(p) || /(^|\/)id_(rsa|ed25519|ecdsa)$/i.test(p) },
  { name: 'Credential / secret JSON', test: (p) => /(^|\/)[^/]*(secret|credential)[^/]*\.json$/i.test(p) },
  { name: 'Local recorder INI config', test: (p) => /(^|\/)(config|url_config)\.ini$/i.test(p) },
  { name: 'Runtime userData file', test: (p) => /(^|\/)(settings|rooms)\.json$/i.test(p) || /(^|\/)\.rename-history\.json$/i.test(p) },
  { name: 'Unpublished local website', test: (p) => /^website\//i.test(p) },
  { name: 'Reference recorder folder', test: (p) => /^DouyinLiveRecorder_v4\.0\.7\//i.test(p) },
  { name: 'Bundled FFmpeg binary cache', test: (p) => /^build\/ffmpeg\//i.test(p) },
  { name: 'Executable or video binary', test: (p) => /\.(exe|mp4|flv|mkv)$/i.test(p) }
]

const SECRET_CONTENT_RULES = [
  { name: 'Private key block', regex: /-----BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----/ },
  { name: 'GitHub token', regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}\b|\bgithub_pat_[A-Za-z0-9_]{40,}\b/ },
  { name: 'Google / Stitch API key', regex: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { name: 'AWS access key', regex: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'Discord webhook URL with token', regex: /https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\/\d{15,}\/[A-Za-z0-9_-]{20,}/ },
  { name: 'Telegram bot token', regex: /\b\d{8,10}:[A-Za-z0-9_-]{30,}\b/ },
  { name: 'Session cookie secret', regex: /\b(?:ttwid|passport_csrf_token|d_ticket|msToken)=[A-Za-z0-9%_.-]{16,}/ },
  { name: 'Personal Windows user path', regex: /[A-Za-z]:\\Users\\(?!demo\\|user\\|Public\\)[^\\\s"']+/i }
]

const SELF_EXCLUDED_PATHS = new Set([
  'scripts/git-secret-guard.mjs',
  'tests/secretGuard.test.mjs'
])

export function findBlockedFilePaths(filePaths) {
  const violations = []
  for (const rawPath of filePaths) {
    const normalized = rawPath.replace(/\\/g, '/').trim()
    if (!normalized) continue
    for (const rule of BLOCKED_PATH_RULES) {
      if (rule.test(normalized)) {
        violations.push({ file: normalized, rule: rule.name })
        break
      }
    }
  }
  return violations
}

export function scanDiffForSecrets(diffText) {
  const violations = []
  let currentFile = ''
  const lines = diffText.split(/\r?\n/)

  for (const line of lines) {
    if (line.startsWith('+++ b/')) {
      currentFile = line.slice(6).replace(/\\/g, '/').trim()
      continue
    }
    if (!line.startsWith('+') || line.startsWith('+++')) {
      continue
    }
    if (!currentFile || SELF_EXCLUDED_PATHS.has(currentFile)) {
      continue
    }
    const addedContent = line.slice(1)
    for (const rule of SECRET_CONTENT_RULES) {
      if (rule.regex.test(addedContent)) {
        violations.push({
          file: currentFile,
          rule: rule.name,
          snippet: addedContent.trim().slice(0, 60)
        })
      }
    }
  }
  return violations
}

function runGit(args) {
  return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
}

function main() {
  const isPushMode = process.argv.includes('--push')

  const fileListRaw = isPushMode
    ? runGit(['ls-files'])
    : runGit(['diff', '--cached', '--name-only', '--diff-filter=ACMR'])
  const filePaths = fileListRaw
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)

  const pathViolations = findBlockedFilePaths(filePaths)

  let contentViolations = []
  if (!isPushMode) {
    const stagedDiff = runGit(['diff', '--cached', '-U0'])
    contentViolations = scanDiffForSecrets(stagedDiff)
  }

  if (pathViolations.length === 0 && contentViolations.length === 0) {
    process.exit(0)
  }

  console.error('\n[SECRET-GUARD] 硬門控攔截：偵測到敏感檔案或憑證外洩風險！\n')
  for (const v of pathViolations) {
    console.error(`  ✗ 禁止提交的檔案：${v.file}（規則：${v.rule}）`)
  }
  for (const v of contentViolations) {
    console.error(`  ✗ 疑似外洩憑證：${v.file}（規則：${v.rule}）`)
  }
  console.error('\n請先移除敏感檔案或憑證（例如執行 git reset HEAD <檔案>），再重新提交。\n')
  process.exit(1)
}

const isDirectRun =
  process.argv[1] && basename(fileURLToPath(import.meta.url)) === basename(process.argv[1])

if (isDirectRun) {
  main()
}
