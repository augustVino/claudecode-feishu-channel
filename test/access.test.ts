import { describe, test, expect } from 'bun:test'
import {
  pruneExpiredEntries,
  gateWith,
  approvePairWith,
  buildKnownChatIds,
  type Access,
} from '../access'

const now = Date.now()
const HOUR = 60 * 60 * 1000

describe('access control', () => {
  describe('pruneExpiredEntries', () => {
    test('removes expired entries', () => {
      const access: Access = {
        allowFrom: [], knownChats: {},
        pending: {
          abc123: {
            openId: 'ou_1', chatId: 'oc_1',
            createdAt: now - HOUR * 2, expiresAt: now - HOUR, replies: 1,
          },
          def456: {
            openId: 'ou_2', chatId: 'oc_2',
            createdAt: now, expiresAt: now + HOUR, replies: 1,
          },
        },
      }
      const result = pruneExpiredEntries(access, now)
      expect(Object.keys(result.pending)).toEqual(['def456'])
    })

    test('returns same object shape when no expired entries', () => {
      const access: Access = {
        allowFrom: ['ou_1'], knownChats: {},
        pending: {},
      }
      const result = pruneExpiredEntries(access, now)
      expect(result.allowFrom).toEqual(['ou_1'])
      expect(Object.keys(result.pending)).toHaveLength(0)
    })
  })

  describe('gateWith', () => {
    test('delivers for authorized user', () => {
      const access: Access = { allowFrom: ['ou_auth'], knownChats: {}, pending: {} }
      const result = gateWith(access, 'ou_auth', 'oc_chat', now)
      expect(result.action).toBe('deliver')
    })

    test('generates pairing code for unknown user', () => {
      const access: Access = { allowFrom: [], knownChats: {}, pending: {} }
      const result = gateWith(access, 'ou_new', 'oc_chat', now)
      expect(result.action).toBe('pair')
      if (result.action === 'pair') {
        expect(result.code).toHaveLength(6)
        expect(result.isResend).toBe(false)
      }
    })

    test('resends existing pairing code for same user', () => {
      const access: Access = {
        allowFrom: [], knownChats: {},
        pending: {
          abc123: {
            openId: 'ou_new', chatId: 'oc_chat',
            createdAt: now, expiresAt: now + HOUR, replies: 1,
          },
        },
      }
      const result = gateWith(access, 'ou_new', 'oc_chat', now)
      expect(result.action).toBe('pair')
      if (result.action === 'pair') {
        expect(result.code).toBe('abc123')
        expect(result.isResend).toBe(true)
      }
    })

    test('drops after max replies exhausted', () => {
      const access: Access = {
        allowFrom: [], knownChats: {},
        pending: {
          abc123: {
            openId: 'ou_new', chatId: 'oc_chat',
            createdAt: now, expiresAt: now + HOUR, replies: 2,
          },
        },
      }
      const result = gateWith(access, 'ou_new', 'oc_chat', now)
      expect(result.action).toBe('drop')
    })

    test('drops when too many pending codes', () => {
      const access: Access = {
        allowFrom: [], knownChats: {},
        pending: {
          code1: { openId: 'ou_1', chatId: 'oc_1', createdAt: now, expiresAt: now + HOUR, replies: 1 },
          code2: { openId: 'ou_2', chatId: 'oc_2', createdAt: now, expiresAt: now + HOUR, replies: 1 },
          code3: { openId: 'ou_3', chatId: 'oc_3', createdAt: now, expiresAt: now + HOUR, replies: 1 },
        },
      }
      const result = gateWith(access, 'ou_4', 'oc_4', now)
      expect(result.action).toBe('drop')
    })
  })

  describe('approvePairWith', () => {
    test('approves valid code and moves openId to allowFrom', () => {
      const access: Access = {
        allowFrom: [], knownChats: {},
        pending: {
          abc123: {
            openId: 'ou_new', chatId: 'oc_chat',
            createdAt: now, expiresAt: now + HOUR, replies: 1,
          },
        },
      }
      const result = approvePairWith(access, 'abc123', now)
      expect(result).not.toBeNull()
      expect(result!.access.allowFrom).toContain('ou_new')
      expect(result!.access.pending).not.toHaveProperty('abc123')
      expect(result!.chatId).toBe('oc_chat')
    })

    test('rejects expired code', () => {
      const access: Access = {
        allowFrom: [], knownChats: {},
        pending: {
          abc123: {
            openId: 'ou_new', chatId: 'oc_chat',
            createdAt: now - HOUR * 2, expiresAt: now - HOUR, replies: 1,
          },
        },
      }
      const result = approvePairWith(access, 'abc123', now)
      expect(result).toBeNull()
    })

    test('rejects unknown code', () => {
      const access: Access = { allowFrom: [], knownChats: {}, pending: {} }
      const result = approvePairWith(access, 'nonexist', now)
      expect(result).toBeNull()
    })

    test('does not duplicate openId in allowFrom', () => {
      const access: Access = {
        allowFrom: ['ou_new'], knownChats: {},
        pending: {
          abc123: {
            openId: 'ou_new', chatId: 'oc_chat',
            createdAt: now, expiresAt: now + HOUR, replies: 1,
          },
        },
      }
      const result = approvePairWith(access, 'abc123', now)
      expect(result!.access.allowFrom).toEqual(['ou_new'])
    })
  })

  describe('buildKnownChatIds', () => {
    test('includes chatIds from pending entries', () => {
      const access: Access = {
        allowFrom: ['ou_1'], knownChats: {},
        pending: {
          abc: { openId: 'ou_2', chatId: 'oc_chat2', createdAt: now, expiresAt: now + HOUR, replies: 1 },
        },
      }
      const known = buildKnownChatIds(access)
      expect(known).toContain('oc_chat2')
    })

    test('returns empty set for empty access', () => {
      const access: Access = { allowFrom: [], knownChats: {}, pending: {} }
      const known = buildKnownChatIds(access)
      expect(known.size).toBe(0)
    })
  })
})
