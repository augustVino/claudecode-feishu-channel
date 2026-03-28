import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync, rmSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { ACCESS_FILE, STATE_DIR, APPROVED_DIR } from './config.js'

// ============ Types ============

export interface PendingEntry {
  openId: string
  chatId: string
  createdAt: number
  expiresAt: number
  replies: number
}

export interface Access {
  allowFrom: string[]           // Authorized open_id list
  knownChats: Record<string, string>  // chatId -> openId mapping for approved chats
  pending: Record<string, PendingEntry>
}

export type GateResult =
  | { action: 'deliver' }
  | { action: 'drop' }
  | { action: 'pair'; code: string; isResend: boolean }

const MAX_PENDING = 3
const PAIRING_TTL_MS = 60 * 60 * 1000
const MAX_PAIRING_REPLIES = 2

// ============ Pure Logic Functions ============

export function pruneExpiredEntries(access: Access, now: number): Access {
  const nextPending: Record<string, PendingEntry> = {}
  for (const [code, entry] of Object.entries(access.pending)) {
    if (now <= entry.expiresAt) {
      nextPending[code] = entry
    }
  }
  return { ...access, pending: nextPending }
}

export function gateWith(access: Access, openId: string, chatId: string, now: number): GateResult & { access: Access } {
  const pruned = pruneExpiredEntries(access, now)

  if (pruned.allowFrom.includes(openId)) {
    return { action: 'deliver', access: pruned }
  }

  for (const [code, entry] of Object.entries(pruned.pending)) {
    if (entry.openId === openId) {
      if (entry.replies >= MAX_PAIRING_REPLIES) {
        return { action: 'drop', access: pruned }
      }
      const updated: PendingEntry = { ...entry, replies: entry.replies + 1 }
      return {
        action: 'pair',
        code,
        isResend: true,
        access: { ...pruned, pending: { ...pruned.pending, [code]: updated } },
      }
    }
  }

  if (Object.keys(pruned.pending).length >= MAX_PENDING) {
    return { action: 'drop', access: pruned }
  }

  const code = randomBytes(3).toString('hex')
  const newEntry: PendingEntry = {
    openId,
    chatId,
    createdAt: now,
    expiresAt: now + PAIRING_TTL_MS,
    replies: 1,
  }
  return {
    action: 'pair',
    code,
    isResend: false,
    access: { ...pruned, pending: { ...pruned.pending, [code]: newEntry } },
  }
}

export function approvePairWith(access: Access, code: string, now: number): { access: Access; openId: string; chatId: string } | null {
  const entry = access.pending[code]
  if (!entry || now > entry.expiresAt) {
    return null
  }

  const nextPending = { ...access.pending }
  delete nextPending[code]

  const allowFrom = access.allowFrom.includes(entry.openId)
    ? access.allowFrom
    : [...access.allowFrom, entry.openId]

  const knownChats = { ...access.knownChats, [entry.chatId]: entry.openId }

  return {
    access: { allowFrom, knownChats, pending: nextPending },
    openId: entry.openId,
    chatId: entry.chatId,
  }
}

export function buildKnownChatIds(access: Access): Set<string> {
  const ids = new Set<string>()
  for (const entry of Object.values(access.pending)) {
    ids.add(entry.chatId)
  }
  return ids
}

// ============ I/O Functions ============

export function loadAccess(): Access {
  try {
    return JSON.parse(readFileSync(ACCESS_FILE, 'utf8'))
  } catch {
    return { allowFrom: [], knownChats: {}, pending: {} }
  }
}

export function saveAccess(access: Access): void {
  if (!existsSync(STATE_DIR)) {
    mkdirSync(STATE_DIR, { recursive: true, mode: 0o700 })
  }
  const tmp = ACCESS_FILE + '.tmp'
  writeFileSync(tmp, JSON.stringify(access, null, 2), { mode: 0o600 })
  renameSync(tmp, ACCESS_FILE)
}

export function gate(openId: string, chatId: string): GateResult {
  const result = gateWith(loadAccess(), openId, chatId, Date.now())
  saveAccess(result.access)
  return result
}

export function approvePair(code: string): { openId: string; chatId: string } | null {
  const access = loadAccess()
  const result = approvePairWith(access, code, Date.now())
  if (result) {
    saveAccess(result.access)
  }
  return result
}

export function assertAllowedChat(chatId: string): void {
  const access = loadAccess()
  // Check approved chats first (persistent)
  if (chatId in access.knownChats) return
  // Then check pending chats
  const knownChatIds = buildKnownChatIds(access)
  if (knownChatIds.has(chatId)) return
  throw new Error(`chat ${chatId} is not allowlisted`)
}

// ============ File-based Approval Polling ============

export function checkApprovals(): string[] {
  const approved: string[] = []
  try {
    const files = readdirSync(APPROVED_DIR)
    for (const code of files) {
      const result = approvePair(code)
      if (result) {
        approved.push(result.openId)
      }
      try { rmSync(join(APPROVED_DIR, code)) } catch { /* ignore */ }
    }
  } catch {
    // APPROVED_DIR doesn't exist yet
  }
  return approved
}
