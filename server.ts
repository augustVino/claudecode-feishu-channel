#!/usr/bin/env bun
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { ListToolsRequestSchema, CallToolRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import { getConfig } from './config.js'
import { createLarkClient, startFeishuWS, sendTextMessage } from './feishu.js'
import { gate, assertAllowedChat, checkApprovals } from './access.js'

// ============ Configuration & Clients ============

const config = getConfig()
const larkClient = createLarkClient(config.appId, config.appSecret, config.proxy)

// ============ Permission Reply Regex ============

export const PERMISSION_REPLY_RE = /^\s*(y|yes|n|no)\s+([a-km-z]{5})\s*$/i

// ============ State ============

const pendingPermissions = new Map<string, string>()
let lastActiveChatId: string | undefined

// ============ Process Error Handlers ============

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
      'Always include the chat_id when replying.',
      'Permission approval messages are handled automatically.',
    ].join('\n'),
  },
)

// ============ Reply Tool ============

mcp.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: 'reply',
      description: 'Send a message back to the Feishu chat',
      inputSchema: {
        type: 'object' as const,
        properties: {
          chat_id: { type: 'string', description: 'Feishu chat_id to reply to' },
          text: { type: 'string', description: 'Message text to send' },
        },
        required: ['chat_id', 'text'],
      },
    },
  ],
}))

mcp.setRequestHandler(CallToolRequestSchema, async (req) => {
  if (req.params.name !== 'reply') {
    return {
      content: [{ type: 'text' as const, text: `unknown tool: ${req.params.name}` }],
      isError: true,
    }
  }

  const args = (req.params.arguments ?? {}) as Record<string, unknown>
  const chatId = args.chat_id as string
  const text = args.text as string

  try {
    assertAllowedChat(chatId)
    await sendTextMessage(larkClient, chatId, text)
    return { content: [{ type: 'text' as const, text: 'sent' }] }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    return {
      content: [{ type: 'text' as const, text: `reply failed: ${msg}` }],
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

// ============ Connect MCP Transport ============

await mcp.connect(new StdioServerTransport())

// ============ Feishu Message Handler ============

startFeishuWS(config.appId, config.appSecret, config.proxy, async (openId, text, chatId) => {
  try {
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
        params: { request_id: requestId, behavior: verdict },
      })

      pendingPermissions.delete(requestId)
      await sendTextMessage(larkClient, chatId, `Permission ${verdict}d for ${requestId}`)
      return
    }

    // Normal message -> forward to Claude Code
    await mcp.notification({
      method: 'notifications/claude/channel',
      params: { content: text, meta: { chat_id: chatId, user_id: openId } },
    })
  } catch (err) {
    process.stderr.write(`message handler error: ${err}\n`)
    try {
      await sendTextMessage(larkClient, chatId, `Internal error processing your message`)
    } catch { /* give up */ }
  }
})

// ============ Approval Polling ============

setInterval(() => {
  checkApprovals()
}, 5000).unref()

// ============ Graceful Shutdown ============

process.stdin.on('end', () => process.exit(0))
process.on('SIGTERM', () => process.exit(0))
process.on('SIGINT', () => process.exit(0))
