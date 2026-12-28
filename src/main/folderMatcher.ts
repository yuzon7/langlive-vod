import { existsSync } from 'fs'
import { readdir } from 'fs/promises'
import { join } from 'path'
import type {
  FolderMatchItem,
  FolderMatchType,
  FolderSyncResult,
  RoomItem
} from '../shared/types'
import { sanitizeFileName } from './ffmpeg'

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
  claimedRoomIds: Set<string>
): { room: Pick<RoomItem, 'roomId' | 'anchorName'>; matchType: FolderMatchType } | null {
  const lowerFolder = folderName.trim().toLowerCase()
  if (!lowerFolder) {
    return null
  }

  const available = rooms.filter((r) => !claimedRoomIds.has(r.roomId))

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

  // 4. Normalized fuzzy match (ignoring emojis, spaces, punctuation)
  const normFolder = normalizeAnchorName(folderName)
  if (normFolder.length >= 2) {
    for (const room of available) {
      const normAnchor = normalizeAnchorName(room.anchorName)
      if (
        normAnchor.length >= 2 &&
        (normFolder === normAnchor ||
          normFolder.includes(normAnchor) ||
          normAnchor.includes(normFolder))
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
  rooms: Pick<RoomItem, 'roomId' | 'anchorName'>[]
): FolderSyncResult {
  const matched: FolderMatchItem[] = []
  const unmatchedFolders: string[] = []
  const claimedRoomIds = new Set<string>()

  for (const folderName of folderNames) {
    const hit = findRoomMatch(folderName, rooms, claimedRoomIds)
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
    unmatchedFolders
  }
}

export async function scanAndMatchFolders(
  targetDir: string,
  rooms: Pick<RoomItem, 'roomId' | 'anchorName'>[]
): Promise<FolderSyncResult> {
  if (!targetDir || !existsSync(targetDir)) {
    return {
      scannedDir: targetDir,
      totalFolders: 0,
      matched: [],
      unmatchedFolders: []
    }
  }

  const entries = await readdir(targetDir, { withFileTypes: true })
  const folderNames = entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b))

  return matchFoldersToRooms(targetDir, folderNames, rooms)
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
