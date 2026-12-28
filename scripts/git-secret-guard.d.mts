export interface PathViolation {
  file: string
  rule: string
}

export interface SecretViolation {
  file: string
  rule: string
  snippet: string
}

export function findBlockedFilePaths(filePaths: string[]): PathViolation[]
export function scanDiffForSecrets(diffText: string): SecretViolation[]
