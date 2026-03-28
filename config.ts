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
