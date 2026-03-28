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
  const wsClient = new lark.WSClient({
    appId,
    appSecret,
    domain: lark.Domain.Feishu,
    autoReconnect: true,
    loggerLevel: lark.LoggerLevel.error,
    ...(proxy ? { agent: new HttpsProxyAgent(proxy), httpInstance: (() => {
      const httpInstance = lark.defaultHttpInstance
      applyProxy(httpInstance, proxy)
      httpInstance.defaults.timeout = 10000
      return httpInstance
    })() } : {}),
  })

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
