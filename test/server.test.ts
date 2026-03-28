import { describe, test, expect } from 'bun:test'

// Test the permission reply regex (pure logic, no MCP dependency)
const PERMISSION_REPLY_RE = /^\s*(y|yes|n|no)\s+([a-km-z]{5})\s*$/i

describe('server routing', () => {
  describe('permission reply regex', () => {
    test('matches "yes abcde"', () => {
      const m = PERMISSION_REPLY_RE.exec('yes abcde')
      expect(m).not.toBeNull()
      expect(m![1]).toBe('yes')
      expect(m![2]).toBe('abcde')
    })

    test('matches "no xyzab"', () => {
      const m = PERMISSION_REPLY_RE.exec('no xyzab')
      expect(m).not.toBeNull()
      expect(m![1]).toBe('no')
      expect(m![2]).toBe('xyzab')
    })

    test('matches with leading/trailing whitespace', () => {
      const m = PERMISSION_REPLY_RE.exec('  yes abcde  ')
      expect(m).not.toBeNull()
    })

    test('does not match plain "yes"', () => {
      expect(PERMISSION_REPLY_RE.exec('yes')).toBeNull()
    })

    test('does not match with letter l in code', () => {
      expect(PERMISSION_REPLY_RE.exec('yes abcle')).toBeNull()
    })

    test('does not match 4-char code', () => {
      expect(PERMISSION_REPLY_RE.exec('yes abcd')).toBeNull()
    })

    test('does not match 6-char code', () => {
      expect(PERMISSION_REPLY_RE.exec('yes abcdef')).toBeNull()
    })

    test('case insensitive matching', () => {
      const m = PERMISSION_REPLY_RE.exec('YES ABCDE')
      expect(m).not.toBeNull()
    })
  })
})
