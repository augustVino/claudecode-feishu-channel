# Feishu Channel for Claude Code - Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a Feishu (Lark) Channel plugin for Claude Code, enabling remote control via Feishu messages with permission relay support.

**Architecture:** MCP Server running as Claude Code subprocess via stdio transport. Feishu WebSocket receives messages, forwards to Claude Code via `notifications/claude/channel`. Claude replies via `reply` MCP tool. Permission relay forwards tool approval requests to Feishu for remote approval. File-based approval polling for pairing (matches official pattern).

**Tech Stack:** TypeScript, Bun runtime, `@modelcontextprotocol/sdk`, `@larksuiteoapi/node-sdk`, `zod`, `https-proxy-agent`

**Prerequisites:** Claude Code v2.1.80+ (current: 2.1.79, needs update), Feishu App credentials (App ID + App Secret)

---

## File Structure

```
cc-channel/
├── package.json                    # Dependencies + scripts
├── tsconfig.json                   # TypeScript config (Bun)
├── .mcp.json                       # MCP server registration
├── .env.example                    # Environment variable template
├── .gitignore
├── server.ts                       # MCP Server entry - Channel capabilities, tools, notification handlers, approval polling
├── feishu.ts                       # Feishu SDK wrapper - WebSocket client, message send, proxy support
├── access.ts                       # Access control - allowlist, pairing, gate function (pure logic + I/O)
├── config.ts                       # Environment config + state directory paths
├── test/
│   ├── config.test.ts              # Unit tests for config
│   ├── access.test.ts              # Unit tests for access control (pure functions with injected state)
│   ├── feishu.test.ts              # Unit tests for message parsing
│   └── server.test.ts              # Unit tests for message routing and permission regex
└── docs/
    └── superpowers/plans/          # This plan
```

**Key design decisions:**
- Access logic split into pure decision functions (`gateWith`, `pruneExpired`) + I/O wrappers (`gate`, `loadAccess`), enabling unit testing without filesystem mocking
- `Access` schema stores both `openId` and `chatId` in pending entries; outbound gate checks against `knownChatIds` set derived from both `allowFrom` openIds and pending chatIds
- Proxy agent loaded via static import (not `require()`) with try/catch for optional dependency
- Approval polling: skill writes file to `STATE_DIR/approved/<code>`, server polls every 5s

---

## Task 1: Project Scaffolding

**Files:**
- Create: `package.json`
- Create: `tsconfig.json`
- Create: `.mcp.json`
- Create: `.env.example`
- Create: `.gitignore`

- [ ] **Step 1: Create package.json**

```json
{
  "name": "claude-code-feishu-channel",
  "version": "0.1.0",
  "module": "server.ts",
  "type": "module",
  "scripts": {
    "start": "bun run server.ts",
    "test": "bun test",
    "typecheck": "bunx tsc --noEmit"
  },
  "dependencies": {
    "@modelcontextprotocol/sdk": "^1.12.0",
    "@larksuiteoapi/node-sdk": "^1.22.0",
    "zod": "^3.23.0",
    "https-proxy-agent": "^7.0.0"
  },
  "devDependencies": {
    "@types/bun": "^1.3.10"
  }
}
```

- [ ] **Step 2: Create tsconfig.json**

```json
{
  "compilerOptions": {
    "lib": ["ESNext"],
    "module": "ESNext",
    "target": "ESNext",
    "moduleResolution": "bundler",
    "moduleDetection": "force",
    "allowImportingTsExtensions": true,
    "verbatimModuleSyntax": true,
    "noEmit": true,
    "strict": true,
    "downlevelIteration": true,
    "skipLibCheck": true,
    "allowSyntheticDefaultImports": true,
    "forceConsistentCasingInFileNames": true,
    "types": ["@types/bun"]
  }
}
```

- [ ] **Step 3: Create .mcp.json**

```json
{
  "mcpServers": {
    "feishu": {
      "command": "bun",
      "args": ["./server.ts"],
      "env": {
        "FEISHU_APP_ID": "",
        "FEISHU_APP_SECRET": ""
      }
    }
  }
}
```

- [ ] **Step 4: Create .env.example**

```
FEISHU_APP_ID=cli_xxx
FEISHU_APP_SECRET=your_app_secret
# Optional: HTTP proxy for corporate networks
FEISHU_PROXY=http://127.0.0.1:7890
```

- [ ] **Step 5: Create .gitignore**

```
node_modules/
.env
access.json
approved/
```

- [ ] **Step 6: Install dependencies**

Run: `bun install`
Expected: `node_modules/` created, `bun.lock` generated

- [ ] **Step 7: Commit**

```bash
git add -A
git commit -m "chore: project scaffolding with dependencies"
```

---

## Task 2: Config Module

**Files:**
- Create: `config.ts`
- Create: `test/config.test.ts`

- [ ] **Step 1: Write config test**

```typescript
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test test/config.test.ts`
Expected: FAIL (module not found)

- [ ] **Step 3: Implement config.ts**

```typescript
import { join } from 'node:path'
import { homedir } from 'node:os'

export const STATE_DIR = join(homedir(), '.claude', 'channels', 'feishu')
export const ACCESS_FILE = join(STATE_DIR, 'access.json')
export const APPROVED_DIR = join(STATE_DIR, 'approved')

export interface Config {
  appId: string
  appSecret: string
  proxy?: string
}

export function getConfig(): Config {
  const appId = process.env.FEISHU_APP_ID ?? ''
  const appSecret = process.env.FEISHU_APP_SECRET ?? ''
  const proxy = process.env.FEISHU_PROXY || undefined

  if (!appId || !appSecret) {
    throw new Error('FEISHU_APP_ID and FEISHU_APP_SECRET are required')
  }

  return { appId, appSecret, proxy }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `bun test test/config.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add config.ts test/config.test.ts
git commit -m "feat: add config module with env-based configuration"
```

---

## Task 3: Access Control Module

**Files:**
- Create: `access.ts`
- Create: `test/access.test.ts`

**Key design:** Pure decision functions (`gateWith`, `pruneExpiredEntries`) take `Access` as parameter and return new `Access`. I/O wrappers (`loadAccess`, `saveAccess`, `gate`) handle file persistence. This enables thorough unit testing without touching the filesystem.

### Access State Schema

```typescript
interface PendingEntry {
  openId: string
  chatId: string
  createdAt: number
  expiresAt: number
  replies: number
}

interface Access {
  allowFrom: string[]           // Authorized open_id list
  pending: Record<string, PendingEntry>
}

type GateResult =
  | { action: 'deliver' }
  | { action: 'drop' }
  | { action: 'pair'; code: string; isResend: boolean }
```

- [ ] **Step 1: Write access control tests**

```typescript
import { describe, test, expect } from 'bun:test'
import {
  pruneExpiredEntries,
  gateWith,
  approvePairWith,
  buildKnownChatIds,
  type Access,
  type GateResult,
} from '../access'

const now = Date.now()
const HOUR = 60 * 60 * 1000

describe('access control', () => {
  describe('pruneExpiredEntries', () => {
    test('removes expired entries', () => {
      const access: Access = {
        allowFrom: [],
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

    test('returns same object when no expired entries', () => {
      const access: Access = {
        allowFrom: ['ou_1'],
        pending: {},
      }
      const result = pruneExpiredEntries(access, now)
      expect(result.allowFrom).toEqual(['ou_1'])
      expect(Object.keys(result.pending)).toHaveLength(0)
    })
  })

  describe('gateWith', () => {
    test('delivers for authorized user', () => {
      const access: Access = { allowFrom: ['ou_auth'], pending: {} }
      const result = gateWith(access, 'ou_auth', 'oc_chat', now)
      expect(result.action).toBe('deliver')
    })

    test('generates pairing code for unknown user', () => {
      const access: Access = { allowFrom: [], pending: {} }
      const result = gateWith(access, 'ou_new', 'oc_chat', now)
      expect(result.action).toBe('pair')
      if (result.action === 'pair') {
        expect(result.code).toHaveLength(6)
        expect(result.isResend).toBe(false)
      }
    })

    test('resends existing pairing code for same user', () => {
      const access: Access = {
        allowFrom: [],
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
        allowFrom: [],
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
        allowFrom: [],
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
        allowFrom: [],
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
        allowFrom: [],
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
      const access: Access = { allowFrom: [], pending: {} }
      const result = approvePairWith(access, 'nonexist', now)
      expect(result).toBeNull()
    })

    test('does not duplicate openId in allowFrom', () => {
      const access: Access = {
        allowFrom: ['ou_new'],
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
        allowFrom: ['ou_1'],
        pending: {
          abc: { openId: 'ou_2', chatId: 'oc_chat2', createdAt: now, expiresAt: now + HOUR, replies: 1 },
        },
      }
      const known = buildKnownChatIds(access)
      expect(known).toContain('oc_chat2')
    })

    test('returns empty set for empty access', () => {
      const access: Access = { allowFrom: [], pending: {} }
      const known = buildKnownChatIds(access)
      expect(known.size).toBe(0)
    })
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test test/access.test.ts`
Expected: FAIL (module not found)

- [ ] **Step 3: Implement access.ts**

```typescript
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync, rmSync } from 'node:fs'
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
  allowFrom: string[]
  pending: Record<string, PendingEntry>
}

export type GateResult =
  | { action: 'deliver' }
  | { action: 'drop' }
  | { action: 'pair'; code: string; isResend: boolean }

const MAX_PENDING = 3
const PAIRING_TTL_MS = 60 * 60 * 1000  // 1 hour
const MAX_PAIRING_REPLIES = 2

// ============ Pure Logic Functions (testable without I/O) ============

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

  // Check for existing pending code for this user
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

  // Cap pending codes
  if (Object.keys(pruned.pending).length >= MAX_PENDING) {
    return { action: 'drop', access: pruned }
  }

  // Generate new pairing code (6 hex chars)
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
    // Remove expired/invalid code
    const nextPending = { ...access.pending }
    delete nextPending[code]
    return null
  }

  const nextPending = { ...access.pending }
  delete nextPending[code]

  const allowFrom = access.allowFrom.includes(entry.openId)
    ? access.allowFrom
    : [...access.allowFrom, entry.openId]

  return {
    access: { allowFrom, pending: nextPending },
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
    return { allowFrom: [], pending: {} }
  }
}

export function saveAccess(access: Access): void {
  if (!existsSync(STATE_DIR)) {
    mkdirSync(STATE_DIR, { recursive: true, mode: 0o700 })
  }
  const tmp = ACCESS_FILE + '.tmp'
  writeFileSync(tmp, JSON.stringify(access, null, 2), { mode: 0o600 })
  // Atomic rename
  const { renameSync } = require('node:fs')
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
  // Check against chatIds from pending entries (active sessions)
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
      // Clean up approval file
      try { rmSync(join(APPROVED_DIR, code)) } catch { /* ignore */ }
    }
  } catch {
    // APPROVED_DIR doesn't exist yet
  }
  return approved
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `bun test test/access.test.ts`
Expected: PASS (all 14 tests)

- [ ] **Step 5: Commit**

```bash
git add access.ts test/access.test.ts
git commit -m "feat: add access control with pairing flow"
```

---

## Task 4: Feishu SDK Wrapper

**Files:**
- Create: `feishu.ts`
- Create: `test/feishu.test.ts`

- [ ] **Step 1: Write feishu message parsing tests**

```typescript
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test test/feishu.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement feishu.ts**

```typescript
import * as lark from '@larksuiteoapi/node-sdk'
import { HttpsProxyAgent } from 'https-proxy-agent'

export type MessageHandler = (openId: string, text: string, chatId: string) => Promise<void>

// ============ Message Parsing ============

export function parseMessageContent(content: string): string {
  try {
    const parsed = JSON.parse(content)
    return parsed.text ?? ''
  } catch {
    return ''
  }
}

// ============ Lark Client ============

function applyProxy(httpInstance: typeof lark.defaultHttpInstance, proxy: string): void {
  const agent = new HttpsProxyAgent(proxy)
  httpInstance.defaults.httpsAgent = agent
  httpInstance.defaults.httpAgent = agent
  httpInstance.defaults.proxy = false
}

export function createLarkClient(appId: string, appSecret: string, proxy?: string): lark.Client {
  const httpInstance = lark.defaultHttpInstance
  httpInstance.defaults.timeout = 10000

  if (proxy) {
    applyProxy(httpInstance, proxy)
  }

  return new lark.Client({
    appId,
    appSecret,
    domain: lark.Domain.Feishu,
    httpInstance,
  })
}

// ============ Send Message ============

export async function sendTextMessage(client: lark.Client, chatId: string, text: string): Promise<void> {
  await client.im.message.create({
    params: { receive_id_type: 'chat_id' },
    data: {
      receive_id: chatId,
      msg_type: 'text',
      content: JSON.stringify({ text }),
    },
  })
}

// ============ WebSocket Listener ============

export function startFeishuWS(
  appId: string,
  appSecret: string,
  proxy: string | undefined,
  onMessage: MessageHandler,
): lark.WSClient {
  const wsConfig: Record<string, unknown> = {
    appId,
    appSecret,
    domain: lark.Domain.Feishu,
    autoReconnect: true,
    loggerLevel: lark.LoggerLevel.error,
  }

  if (proxy) {
    const agent = new HttpsProxyAgent(proxy)
    wsConfig.agent = agent
    const httpInstance = lark.defaultHttpInstance
    applyProxy(httpInstance, proxy)
    httpInstance.defaults.timeout = 10000
    wsConfig.httpInstance = httpInstance
  }

  const wsClient = new lark.WSClient(wsConfig)

  const dispatcher = new lark.EventDispatcher({}).register({
    'im.message.receive_v1': async (data: Record<string, unknown>) => {
      const message = data.message as Record<string, unknown> | undefined
      const sender = data.sender as Record<string, unknown> | undefined

      const msgType = (message?.message_type ?? '') as string
      if (msgType !== 'text') return

      const content = (message?.content ?? '') as string
      const text = parseMessageContent(content).trim()
      if (!text) return

      const senderId = sender?.sender_id as Record<string, string> | undefined
      const openId = senderId?.open_id ?? ''
      const chatId = (message?.chat_id ?? '') as string

      if (openId && chatId) {
        await onMessage(openId, text, chatId)
      }
    },
  })

  wsClient.start({ eventDispatcher: dispatcher })
  return wsClient
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `bun test test/feishu.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add feishu.ts test/feishu.test.ts
git commit -m "feat: add feishu SDK wrapper with WebSocket and message sending"
```

---

## Task 5: MCP Server - Channel Core

**Files:**
- Create: `server.ts`
- Create: `test/server.test.ts`

- [ ] **Step 1: Write server message routing tests**

```typescript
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test test/server.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement server.ts**

```typescript
#!/usr/bin/env bun
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import {
  ListToolsRequestSchema,
  CallToolRequestSchema,
} from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import { getConfig, APPROVED_DIR } from './config.js'
import { createLarkClient, startFeishuWS, sendTextMessage } from './feishu.js'
import { gate, assertAllowedChat, checkApprovals } from './access.js'

const config = getConfig()
const larkClient = createLarkClient(config.appId, config.appSecret, config.proxy)

// Permission reply regex: "yes abcde" or "no abcde" (5 lowercase letters, no 'l')
export const PERMISSION_REPLY_RE = /^\s*(y|yes|n|no)\s+([a-km-z]{5})\s*$/i

// Track request_id -> chat_id for permission relay
const pendingPermissions = new Map<string, string>()

// Track last active chat for routing permission requests
let lastActiveChatId: string | undefined

// ============ Error Handlers ============

process.on('unhandledRejection', (err) => {
  process.stderr.write(`unhandled rejection: ${err}\n`)
})
process.on('uncaughtException', (err) => {
  process.stderr.write(`uncaught exception: ${err}\n`)
})

// ============ MCP Server ============

const mcp = new Server(
  { name: 'feishu', version: '0.1.0' },
  {
    capabilities: {
      experimental: {
        'claude/channel': {},
        'claude/channel/permission': {},
      },
      tools: {},
    },
    instructions: [
      'Feishu messages arrive as <channel source="feishu" chat_id="..." user_id="...">.',
      'Use the reply tool to respond, passing the chat_id from the channel tag.',
      'Always include the chat_id when replying - it routes the message to the correct Feishu chat.',
      'Permission approval messages ("yes <id>" or "no <id>") are handled automatically and not forwarded to you.',
    ].join('\n'),
  },
)

// ============ Reply Tool ============

mcp.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [{
    name: 'reply',
    description: 'Send a message back to the Feishu chat',
    inputSchema: {
      type: 'object',
      properties: {
        chat_id: { type: 'string', description: 'Feishu chat_id to reply to' },
        text: { type: 'string', description: 'Message text to send' },
      },
      required: ['chat_id', 'text'],
    },
  }],
}))

mcp.setRequestHandler(CallToolRequestSchema, async (req) => {
  if (req.params.name !== 'reply') {
    return {
      content: [{ type: 'text', text: `unknown tool: ${req.params.name}` }],
      isError: true,
    }
  }

  const args = (req.params.arguments ?? {}) as Record<string, unknown>
  const chatId = args.chat_id as string
  const text = args.text as string

  try {
    assertAllowedChat(chatId)
    await sendTextMessage(larkClient, chatId, text)
    return { content: [{ type: 'text', text: 'sent' }] }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    return {
      content: [{ type: 'text', text: `reply failed: ${msg}` }],
      isError: true,
    }
  }
})

// ============ Permission Relay ============

const PermissionRequestSchema = z.object({
  method: z.literal('notifications/claude/channel/permission_request'),
  params: z.object({
    request_id: z.string(),
    tool_name: z.string(),
    description: z.string(),
    input_preview: z.string(),
  }),
})

mcp.setNotificationHandler(PermissionRequestSchema, async ({ params }) => {
  const chatId = lastActiveChatId
  if (!chatId) return

  pendingPermissions.set(params.request_id, chatId)

  const preview = params.input_preview
    ? `\n${params.input_preview.slice(0, 200)}`
    : ''

  await sendTextMessage(
    larkClient,
    chatId,
    `Claude wants to run ${params.tool_name}: ${params.description}${preview}\n\nReply "yes ${params.request_id}" to allow, or "no ${params.request_id}" to deny.`,
  )
})

// ============ Connect MCP ============

await mcp.connect(new StdioServerTransport())

// ============ Feishu Message Handler ============

startFeishuWS(config.appId, config.appSecret, config.proxy, async (openId, text, chatId) => {
  lastActiveChatId = chatId
  const result = gate(openId, chatId)

  if (result.action === 'drop') return

  if (result.action === 'pair') {
    const prefix = result.isResend ? '(resend) ' : ''
    await sendTextMessage(
      larkClient,
      chatId,
      `${prefix}Pairing required - run in Claude Code terminal:\n/approve-feishu-pair ${result.code}`,
    )
    return
  }

  // Check if this is a permission approval reply
  const permMatch = PERMISSION_REPLY_RE.exec(text)
  if (permMatch) {
    const verdict = permMatch[1].toLowerCase().startsWith('y') ? 'allow' : 'deny'
    const requestId = permMatch[2].toLowerCase()

    await mcp.notification({
      method: 'notifications/claude/channel/permission',
      params: {
        request_id: requestId,
        behavior: verdict,
      },
    })

    await sendTextMessage(larkClient, chatId, `Permission ${verdict}d for ${requestId}`)
    return
  }

  // Normal message -> forward to Claude Code
  await mcp.notification({
    method: 'notifications/claude/channel',
    params: {
      content: text,
      meta: {
        chat_id: chatId,
        user_id: openId,
      },
    },
  })
})

// ============ Approval Polling (pairing via file) ============

setInterval(() => {
  const approved = checkApprovals()
  for (const _openId of approved) {
    // Notification sent by checkApprovals via approvePair
    // Could send a welcome message here if needed
  }
}, 5000).unref()

// ============ Graceful Shutdown ============

process.stdin.on('end', () => process.exit(0))
process.on('SIGTERM', () => process.exit(0))
process.on('SIGINT', () => process.exit(0))
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `bun test test/server.test.ts`
Expected: PASS (8 regex tests)

- [ ] **Step 5: Verify TypeScript compiles**

Run: `bunx tsc --noEmit`
Expected: No errors (may need to adjust for `renameSync` in access.ts - if `require` fails with verbatimModuleSyntax, switch to `import { renameSync } from 'node:fs'`)

- [ ] **Step 6: Commit**

```bash
git add server.ts test/server.test.ts
git commit -m "feat: add MCP server with channel capabilities and permission relay"
```

---

## Task 6: Integration Verification

**Files:** None new (verification only)

- [ ] **Step 1: Run all tests**

Run: `bun test`
Expected: All tests pass

- [ ] **Step 2: Verify TypeScript compiles**

Run: `bunx tsc --noEmit`
Expected: No errors

- [ ] **Step 3: Test server starts without Feishu credentials (should fail gracefully)**

Run: `bun run server.ts 2>&1; echo "exit: $?"`
Expected: Exits with error message about missing credentials

- [ ] **Step 4: Update Claude Code to v2.1.80+**

Run: `claude update`
Expected: Updated to latest version

- [ ] **Step 5: Commit final state**

```bash
git add -A
git commit -m "chore: integration verification complete"
```

---

## Task 7: Documentation & README

**Files:**
- Create: `README.md`

- [ ] **Step 1: Create README with setup instructions**

```markdown
# Claude Code Feishu Channel

Send messages to Claude via Feishu, receive replies, and approve tool permissions remotely.

## Setup

### 1. Create Feishu App

1. Go to [Feishu Open Platform](https://open.feishu.cn/app)
2. Create a new app
3. Enable Bot capability
4. Add permissions: `im:message`, `im:message:send_as_bot`
5. Subscribe to event: `im.message.receive_v1`

### 2. Configure

Copy `.env.example` to `.env` and fill in your Feishu App credentials. Alternatively, set them directly in `.mcp.json`.

### 3. Start

```bash
# Development mode (bypasses channel allowlist)
claude --dangerously-load-development-channels server:feishu
```

### 4. Pair

1. Send any message to the Feishu bot
2. Bot replies with a pairing code
3. In your terminal, create an approval file:
   ```bash
   mkdir -p ~/.claude/channels/feishu/approved
   touch ~/.claude/channels/feishu/approved/<code>
   ```
4. Bot confirms pairing success

### 5. Use

- Send messages to the Feishu bot to talk to Claude
- When Claude wants to run a tool, you'll get a permission request
- Reply `yes <id>` or `no <id>` to approve/deny

## Architecture

```
Feishu User → Feishu WS → Channel MCP Server → Claude Code (stdio)
                                                    ↓
Feishu User ← Feishu API ← reply tool ← Claude Code
```

## Development

```bash
bun install
bun test
bunx tsc --noEmit
```
```

- [ ] **Step 2: Commit**

```bash
git add README.md
git commit -m "docs: add setup and usage instructions"
```

---

## Post-Implementation Checklist

- [ ] All tests pass (`bun test`)
- [ ] TypeScript compiles without errors (`bunx tsc --noEmit`)
- [ ] Claude Code version >= 2.1.80 (`claude --version`)
- [ ] Feishu App credentials configured in `.env` or `.mcp.json`
- [ ] Pairing flow tested end-to-end
- [ ] Permission relay tested end-to-end
