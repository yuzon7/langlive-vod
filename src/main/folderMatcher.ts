import { existsSync } from 'fs'
import { readdir } from 'fs/promises'
import { join } from 'path'
import type {
  FolderMatchItem,
  FolderMatchType,
  FolderSyncResult,
  RoomItem,
  SearchAnchorResult
} from '../shared/types'
import { sanitizeFileName } from './ffmpeg'

export interface FolderRenameHint {
  roomId: string
  oldFolderName: string
  newFolderName: string
}

export function normalizeAnchorName(name: string): string {
  return name
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '')
    .trim()
}

function findRoomMatch(
  folderName: string,
  rooms: Pick<RoomItem, 'roomId' | 'anchorName'>[],
  claimedRoomIds: Set<string>,
  renameHints: FolderRenameHint[] = []
): { room: Pick<RoomItem, 'roomId' | 'anchorName'>; matchType: FolderMatchType } | null {
  const lowerFolder = folderName.trim().toLowerCase()
  if (!lowerFolder) {
    return null
  }

  const available = rooms.filter((r) => !claimedRoomIds.has(r.roomId))

  // 0. Hidden rename history match (recognizes previous folder names after streamer renamed)
  for (let i = renameHints.length - 1; i >= 0; i -= 1) {
    const hint = renameHints[i]
    if (!hint) continue
    if (
      hint.oldFolderName.trim().toLowerCase() === lowerFolder ||
      hint.newFolderName.trim().toLowerCase() === lowerFolder
    ) {
      const room = available.find((r) => r.roomId === hint.roomId)
      if (room) {
        return { room, matchType: 'exact_name' }
      }
    }
  }

  // 1. Exact anchor name match (raw or sanitized)
  for (const room of available) {
    const rawLower = room.anchorName.trim().toLowerCase()
    const safeLower = sanitizeFileName(room.anchorName).toLowerCase()
    if (lowerFolder === rawLower || lowerFolder === safeLower) {
      return { room, matchType: 'exact_name' }
    }
  }

  // 2. Exact "<anchorName>_<roomId>" match
  for (const room of available) {
    const combined = `${sanitizeFileName(room.anchorName)}_${room.roomId}`.toLowerCase()
    if (lowerFolder === combined) {
      return { room, matchType: 'name_with_id' }
    }
  }

  // 3. Room ID token match (e.g. "xxx_1000001" or "1000001")
  for (const room of available) {
    const idRegex = new RegExp(`(^|[^0-9])${room.roomId}($|[^0-9])`)
    if (idRegex.test(folderName)) {
      return { room, matchType: 'room_id' }
    }
  }

  // 4. Normalized fuzzy match (full normalized or shared 2+ char segment)
  const normFolder = normalizeAnchorName(folderName)
  const folderSegments = extractSearchKeywords(folderName)
    .slice(1)
    .map((s) => normalizeAnchorName(s))
    .filter((s) => s.length >= 2)

  if (normFolder.length >= 2) {
    for (const room of available) {
      const normAnchor = normalizeAnchorName(room.anchorName)
      if (
        normAnchor.length >= 2 &&
        (normFolder === normAnchor ||
          normFolder.includes(normAnchor) ||
          normAnchor.includes(normFolder) ||
          folderSegments.some((seg) => normAnchor.includes(seg)))
      ) {
        return { room, matchType: 'fuzzy_name' }
      }
    }
  }

  return null
}

export function matchFoldersToRooms(
  scannedDir: string,
  folderNames: string[],
  rooms: Pick<RoomItem, 'roomId' | 'anchorName'>[],
  renameHints: FolderRenameHint[] = []
): FolderSyncResult {
  const matched: FolderMatchItem[] = []
  const unmatchedFolders: string[] = []
  const claimedRoomIds = new Set<string>()

  for (const folderName of folderNames) {
    const hit = findRoomMatch(folderName, rooms, claimedRoomIds, renameHints)
    if (hit) {
      claimedRoomIds.add(hit.room.roomId)
      matched.push({
        folderName,
        folderPath: join(scannedDir, folderName),
        roomId: hit.room.roomId,
        anchorName: hit.room.anchorName,
        matchType: hit.matchType
      })
    } else {
      unmatchedFolders.push(folderName)
    }
  }

  return {
    scannedDir,
    totalFolders: folderNames.length,
    matched,
    added: [],
    unmatchedFolders
  }
}

export function extractSearchKeywords(folderName: string): string[] {
  const candidates: string[] = []
  const raw = folderName.trim()
  if (raw) {
    candidates.push(raw)
  }

  const cleaned = raw
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  if (cleaned && !candidates.includes(cleaned)) {
    candidates.push(cleaned)
  }

  const parts = cleaned.split(' ').filter((p) => p.length >= 2)
  for (const part of parts.reverse()) {
    if (!candidates.includes(part)) {
      candidates.push(part)
    }
  }

  return candidates
}

function scoreCandidateName(folderName: string, candidateName: string, fansCount?: number): number {
  const normFolder = normalizeAnchorName(folderName)
  const normCand = normalizeAnchorName(candidateName)
  if (!normFolder || !normCand) {
    return 0
  }

  let score = 0
  if (normCand === normFolder) {
    score += 1000
  } else if (normCand.includes(normFolder) || normFolder.includes(normCand)) {
    score += 500
  }

  const folderChars = new Set(Array.from(normFolder))
  let shared = 0
  for (const ch of folderChars) {
    if (normCand.includes(ch)) {
      shared += 1
    }
  }
  score += Math.round((shared / folderChars.size) * 300)

  if (typeof fansCount === 'number' && fansCount > 0) {
    score += Math.min(20, Math.log10(fansCount + 1) * 4)
  }

  return score
}

export function pickBestSearchCandidate(
  folderName: string,
  candidates: SearchAnchorResult[]
): SearchAnchorResult | null {
  if (candidates.length === 0) {
    return null
  }
  let best: SearchAnchorResult | null = null
  let bestScore = -1
  for (const item of candidates) {
    const score = scoreCandidateName(folderName, item.anchorName, item.fansCount)
    if (score > bestScore) {
      bestScore = score
      best = item
    }
  }
  return bestScore >= 240 ? best : null
}

export async function scanAndMatchFolders(
  targetDir: string,
  rooms: Pick<RoomItem, 'roomId' | 'anchorName'>[],
  renameHints: FolderRenameHint[] = []
): Promise<FolderSyncResult> {
  if (!targetDir || !existsSync(targetDir)) {
    return {
      scannedDir: targetDir,
      totalFolders: 0,
      matched: [],
      added: [],
      unmatchedFolders: []
    }
  }

  const entries = await readdir(targetDir, { withFileTypes: true })
  const folderNames = entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b))

  return matchFoldersToRooms(targetDir, folderNames, rooms, renameHints)
}

export async function resolveAnchorOutputFolder(
  outputDir: string,
  anchorName: string,
  roomId: string,
  existingOutputFolder?: string
): Promise<string> {
  if (existingOutputFolder && existsSync(existingOutputFolder)) {
    return existingOutputFolder
  }

  const result = await scanAndMatchFolders(outputDir, [{ roomId, anchorName }])
  if (result.matched.length > 0 && result.matched[0]) {
    return result.matched[0].folderPath
  }

  return join(outputDir, `${sanitizeFileName(anchorName)}_${roomId}`)
}
