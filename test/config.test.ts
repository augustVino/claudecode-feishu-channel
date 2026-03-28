import { describe, test, expect } from 'bun:test'
import { STATE_DIR, ACCESS_FILE, APPROVED_DIR } from '../config'

describe('config', () => {
  test('STATE_DIR points to feishu channel directory', () => {
    expect(STATE_DIR).toContain('channels/feishu')
  })

  test('ACCESS_FILE is access.json inside STATE_DIR', () => {
    expect(ACCESS_FILE).toContain(STATE_DIR)
    expect(ACCESS_FILE).toMatch(/access\.json$/)
  })

  test('APPROVED_DIR is approved/ inside STATE_DIR', () => {
    expect(APPROVED_DIR).toContain(STATE_DIR)
    expect(APPROVED_DIR).toMatch(/approved$/)
  })
})
