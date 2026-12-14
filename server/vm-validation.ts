import {modelCatalog} from '../worker/model-options.mjs'
import { createHash } from 'node:crypto'

export const vmHash = (value: string) => createHash('sha256').update(value).digest('hex')
export function safeDeviceAuthorization(value: unknown, personal: boolean) {
  if (!personal || !value || typeof value !== 'object') return null
  const input = value as Record<string, unknown>
  if (input.verificationUrl !== 'https://auth.openai.com/codex/device' || typeof input.userCode !== 'string' || !/^[A-Z0-9-]{4,32}$/.test(input.userCode)) return null
  return { verificationUrl: input.verificationUrl, userCode: input.userCode }
}
export const uuid = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
export function vmMessage(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.length > 12000) throw new Error('Write a message of 1–12,000 characters.')
  return value.trim()
}
export function hostOnline(heartbeat: string | null, now = Date.now()): boolean {
  return Boolean(heartbeat && Number.isFinite(Date.parse(heartbeat)) && now - Date.parse(heartbeat) < 90000)
}
export function safeWorkerStatus(value: unknown) {
  const input = value && typeof value === 'object' ? value as Record<string, unknown> : {}
  return {
    ...(Array.isArray(input.modelCatalog)?{modelCatalog:modelCatalog(input.modelCatalog)}:{}),
    runtime: input.runtime === 'claude' ? 'claude' : 'codex', recordings: false,
    signedIn: input.signedIn === true,
    identity: typeof input.identity === 'string' ? input.identity.slice(0, 160) : null,
    ...(typeof input.workerRevision==='string'&&/^[a-f0-9]{64}$/.test(input.workerRevision)?{workerRevision:input.workerRevision}:{}),
    ...(input.workerOrigin==='https://flowgetapp.vercel.app'?{workerOrigin:input.workerOrigin}:{}),
    version: typeof input.version === 'string' ? input.version.slice(0, 40) : null,
    ...(typeof input.chatgptConnected === 'boolean' ? { chatgptConnected: input.chatgptConnected } : {}),
    ...(typeof input.claudeConnected === 'boolean' ? { claudeConnected: input.claudeConnected } : {}),
    ...(typeof input.workerStartedAt === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(input.workerStartedAt) && Number.isFinite(Date.parse(input.workerStartedAt)) ? { workerStartedAt: input.workerStartedAt } : {}),
  }
}
