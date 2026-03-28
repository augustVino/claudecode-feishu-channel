import { describe, test, expect } from 'bun:test'
import { parseMessageContent } from '../feishu'

describe('feishu', () => {
  describe('parseMessageContent', () => {
    test('parses valid text JSON', () => {
      expect(parseMessageContent('{"text":"hello world"}')).toBe('hello world')
    })

    test('returns empty string for invalid JSON', () => {
      expect(parseMessageContent('not json')).toBe('')
    })

    test('returns empty string for missing text field', () => {
      expect(parseMessageContent('{"other":"value"}')).toBe('')
    })

    test('returns empty string for null text', () => {
      expect(parseMessageContent('{"text":null}')).toBe('')
    })

    test('handles empty string input', () => {
      expect(parseMessageContent('')).toBe('')
    })
  })
})
