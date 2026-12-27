import type {ModelChoice,GenerationOptions} from '../../worker/model-options.mjs'
import type {AttachmentSummary} from './chatAttachments.js'
export const VM_SOURCES = {
  brightspace: { name: 'Brightspace', url: 'https://brightspace.nyu.edu/' },
  gradescope: { name: 'Gradescope', url: 'https://www.gradescope.com/' },
  gmail: { name: 'Gmail', url: 'https://mail.google.com/mail/u/0/' },
  calendar: { name: 'Google Calendar', url: 'https://calendar.google.com/calendar/u/0/r' },
  drive: { name: 'Google Drive', url: 'https://drive.google.com/drive/u/0/my-drive' },
  teams: { name: 'Microsoft Teams', url: 'https://teams.cloud.microsoft/' },
  discord: { name: 'Discord', url: 'https://discord.com/channels/@me' },
  slack: { name: 'Slack', url: 'https://app.slack.com/' },
  instagram: { name: 'Instagram', url: 'https://www.instagram.com/' },
  albert: { name: 'NYU Albert', url: 'https://albert.nyu.edu/' },
  whatsapp: { name: 'WhatsApp', url: 'https://web.whatsapp.com/' },
  x: { name: 'X', url: 'https://x.com/home' },
  whoop: { name: 'WHOOP', url: 'https://app.whoop.com/' },
  linkedin: { name: 'LinkedIn', url: 'https://www.linkedin.com/feed/' },
} as const
export type VmSource = keyof typeof VM_SOURCES
export interface BrowserAccount { id: string; source: VmSource; identity: string | null; label: string | null; active: boolean; verified_at: string }
export interface VmHost { id: string; label: string; online: boolean; heartbeat_at: string | null; capabilities: { modelCatalog?:ModelChoice[]; signedIn?: boolean; identity?: string; version?: string; runtime?: string; chatgptConnected?: boolean; claudeConnected?: boolean } }
export interface VmChat { tutor_subject_id?:string|null; is_main?:boolean;pinned?:boolean;parent_chat_id?:string|null;parent_job_id?:string|null; id: string; title: string; archived?: boolean; updated_at: string; deleted_at?:string|null }
export interface VmJob { is_welcome?:boolean; attachments?:AttachmentSummary[]; approvals?: {id:string;expires_at:string;questions:{id:string;question:string;options:string[]}[]}[]; id: string; chat_id: string | null; kind: string; status: string; message: string; reply: string; error: string | null; created_at: string; started_at: string | null; finished_at: string | null; result: { returnedToDraft?:boolean;steered?:boolean; connected?: boolean; connectedAt?: string; source?: VmSource; signInRequired?: boolean; interrupted?: boolean; liveUrl?: string; expiresAt?: string; deviceCode?: { verificationUrl: string; userCode: string }; sites?: Record<string, { ready: boolean }> } }
export interface VmState { hostController?:{online:boolean;lastSeenAt:string|null}; tutorError?:string|null; planning?:{startedAt:string|null;ready:boolean;revision:number}; queue?: {active:{id:string;chat_id:string|null;kind:string;started_at:string|null}|null;queuedIds:string[]}; accounts?: BrowserAccount[]; google?: { requireGoogleReview?:boolean; exportEnabled?:boolean; configured: boolean; connected: boolean; canEdit?:boolean; identity: string | null; updatedAt: string | null; activeAccountId: string | null; accounts: {id: string; identity: string; updatedAt: string; connected: boolean; canEdit?:boolean; readEnabled?:boolean; canReadMail?:boolean}[] }; power: 'online' | 'offline' | 'starting' | 'preparing'; hosts: VmHost[]; chats: VmChat[]; deletedChats?: VmChat[]; settings: { generation_options?:GenerationOptions;tutor_enabled?:boolean;message_read_consent?: Record<string,string|null>; whatsapp_read_consent_at?: string | null; sources: VmSource[]; schedule_enabled: boolean; sites: Record<string, { ready: boolean; verifiedAt?: string }>; ai_provider: string | null; schedule: { timezone: string; times: string[]; instructions?: string } }; runs: VmJob[]; provisioning: { status: string; error: string | null } | null; personalChatGptAvailable: boolean; hostedChatGptAvailable: boolean; recordings: false }
