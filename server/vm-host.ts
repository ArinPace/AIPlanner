import { randomBytes } from 'node:crypto'
import { ApiError, body, db, json } from './cloud.js'
import { uuid, vmHash } from './vm-validation.js'
import { shouldRunVm } from './vm-power.js'
import { workerRecovery } from './vm-recovery.js'

function checked<T>({ data, error }: { data: T; error: unknown }): NonNullable<T> {
  if (error) throw new ApiError(503, 'Could not access private computer setup.')
  return data as NonNullable<T>
}
async function vmHidden(username:string){return checked(await db().from('planner_vm_settings').select('agent_hidden').eq('username',username).maybeSingle())?.agent_hidden===true}
export async function queuePersonalVm(username: string) {
  if(await vmHidden(username))return
  checked(await db().from('planner_vm_provisioning').upsert({ username }, { onConflict: 'username', ignoreDuplicates: true }))
}
export async function touchVmActivity(username: string) {
  if(await vmHidden(username))return null
  const wakeUntil = new Date(Date.now() + 10 * 60000).toISOString()
  checked(await db().from('planner_vm_provisioning').upsert({ username, wake_until: wakeUntil }, { onConflict: 'username' }))
  return wakeUntil
}
export async function registerVmHost(username: string) {
  if (!(process.env.VM_HOST_OPERATORS || 'arin').split(',').map(x => x.trim()).includes(username)) throw new ApiError(403, 'Only the Windows host operator can register a VM server.')
  const token = 'ppool_' + randomBytes(32).toString('base64url')
  checked(await db().from('planner_vm_pools').update({ revoked_at: new Date().toISOString() }).eq('operator', username).is('revoked_at', null))
  const pool = checked(await db().from('planner_vm_pools').insert({ operator: username, token_hash: vmHash(token) }).select('id,max_vms').single())
  return json({ ...pool, token }, 201)
}
export async function handleVmPool(request: Request, path: string) {
  if (request.method !== 'POST') throw new ApiError(405, 'Use POST.')
  const token = request.headers.get('authorization')?.replace(/^Bearer /, '') || ''
  if (!/^ppool_[A-Za-z0-9_-]{43}$/.test(token)) throw new ApiError(401, 'Host authorization required.')
  const pool = checked(await db().from('planner_vm_pools').select('id,max_vms,heartbeat_at').eq('token_hash', vmHash(token)).is('revoked_at', null).maybeSingle())
  if (!pool) throw new ApiError(401, 'Host registration was revoked.')
  const input = await body(request)
  if(!pool.heartbeat_at||Date.now()-Date.parse(pool.heartbeat_at)>=15000)checked(await db().from('planner_vm_pools').update({ heartbeat_at: new Date().toISOString() }).eq('id', pool.id))
  if (path.endsWith('/status')) {
    if (!Array.isArray(input.guests) || input.guests.length > 100) throw new ApiError(400, 'Report VM states.')
    const computers = checked(await db().from('planner_vm_provisioning').select('username,power_state,power_updated_at').eq('pool_id', pool.id))
    for (const computer of computers) {
      const name = 'planner-' + computer.username.replaceAll('_', '-')
      const guest = input.guests.find((g: { name?: string; state?: string }) => g?.name === name)
      if (!guest || !['Running','Off','Starting','Stopping','Saved','Paused'].includes(guest.state)) continue
      if(computer.power_state!==guest.state||!computer.power_updated_at||Date.now()-Date.parse(computer.power_updated_at)>=15000)checked(await db().from('planner_vm_provisioning').update({ power_state: guest.state, power_updated_at: new Date().toISOString() }).eq('username', computer.username).eq('pool_id', pool.id))
    }
    return json({ ok: true })
  }
  if (path.endsWith('/power')) {
    const computers = checked(await db().from('planner_vm_provisioning').select('username,status,wake_until,lease_until,power_state,recovery_heartbeat_at,recovery_started_at').eq('pool_id', pool.id))
    const decisions = []
    for (const computer of computers) {
      if (computer.status !== 'ready') {
      decisions.push({ username: computer.username, shouldRun: computer.status === 'provisioning' && Date.parse(computer.lease_until || '') > Date.now() })
        continue
      }
      const [settings, jobs, host, rollover, whoop, monitors] = await Promise.all([
        db().from('planner_vm_settings').select('schedule_enabled,schedule,sources').eq('username', computer.username).maybeSingle(),
        db().from('planner_vm_jobs').select('chat_id,kind,status,result,schedule_slot,created_at,finished_at,lease_until').eq('username', computer.username).or(`created_at.gte.${new Date(Date.now() - 86400000).toISOString()},status.in.(queued,running,waiting,paused)`),
        db().from('planner_vm_hosts').select('id,heartbeat_at').eq('username', computer.username).is('revoked_at', null).maybeSingle(),
        db().from('planner_subject_rollovers').select('next_at,last_queued_at').eq('username',computer.username).maybeSingle(),
        db().from('planner_whoop_reviews').select('next_at').eq('username',computer.username).eq('channel','agent').maybeSingle(),
        db().from('planner_albert_watches').select('id').eq('username',computer.username).eq('enabled',true).limit(1),
      ])
      const turnover=checked(rollover);let rolloverAt=turnover?.next_at&&(!turnover.last_queued_at||Date.parse(turnover.next_at)>Date.parse(turnover.last_queued_at))?turnover.next_at:null
      if(rolloverAt&&Date.parse(rolloverAt)<=Date.now()+120000){const main=checked(await db().from('planner_vm_chats').select('id').eq('username',computer.username).eq('is_main',true).maybeSingle());if(main&&jobs.data?.some(job=>job.chat_id===main.id&&job.status==='paused'))rolloverAt=null}
        let whoopAt=settings.data?.sources?.includes('whoop')?checked(whoop)?.next_at:null
      if(whoopAt&&Date.parse(whoopAt)<=Date.now()+120000){const main=checked(await db().from('planner_vm_chats').select('id').eq('username',computer.username).eq('is_main',true).maybeSingle());if(main&&jobs.data?.some(job=>job.chat_id===main.id&&job.status==='paused'))whoopAt=null}
      const wantsRun = Boolean(checked(host)) && shouldRunVm({ hasMonitors:checked(monitors).length>0&&settings.data?.sources?.includes('albert'),whoopAt,rolloverAt,wakeUntil: computer.wake_until, scheduled: checked(settings)?.schedule_enabled || false, schedule: settings.data?.schedule, jobs: checked(jobs) })
      const recovery = workerRecovery({ heartbeat:host.data?.heartbeat_at || null, recoveredHeartbeat:computer.recovery_heartbeat_at, recoveringSince:computer.recovery_started_at, power:computer.power_state, wantsRun, hasLease:checked(jobs).some(job=>job.status==='running'&&Date.parse(job.lease_until||'')>Date.now()) })
      if (recovery === 'stop' && !computer.recovery_started_at) {
        checked(await db().from('planner_vm_provisioning').update({ recovery_heartbeat_at:new Date().toISOString(), recovery_started_at:new Date().toISOString() }).eq('username',computer.username).eq('pool_id',pool.id))
      } else if (recovery === 'start') {
        checked(await db().from('planner_vm_provisioning').update({ recovery_started_at:null }).eq('username',computer.username).eq('pool_id',pool.id))
      }
      decisions.push({ username: computer.username, shouldRun: recovery === 'stop' ? false : wantsRun })
    }
    return json({ computers: decisions, capacity: pool.max_vms })
  }
  if (path.endsWith('/claim')) {
    const count = Number(input.vmCount)
    if (!Number.isSafeInteger(count) || count < 0) throw new ApiError(400, 'Report VM capacity.')
    const code = randomBytes(24).toString('base64url')
    const job = checked(await db().rpc('planner_vm_provision_claim', { p_pool: pool.id, p_code_hash: vmHash(code), p_vm_count: count }))
    return json({ job: job ? { username: job.username, lease: job.lease, code } : null, capacity: pool.max_vms })
  }
  if (path.endsWith('/finish')) {
    if (!uuid(input.lease) || typeof input.username !== 'string') throw new ApiError(400, 'Invalid provisioning lease.')
    const rows = checked(await db().from('planner_vm_provisioning').update({ status: input.error ? 'failed' : 'ready', error: input.error ? 'Your private computer could not be prepared. The server operator needs to retry setup.' : null, updated_at: new Date().toISOString() }).eq('pool_id', pool.id).eq('username', input.username).eq('lease', input.lease).eq('status', 'provisioning').gt('lease_until', new Date().toISOString()).select('username'))
    if (!rows.length) throw new ApiError(409, 'Provisioning lease expired.')
    return json({ ok: true })
  }
  throw new ApiError(404, 'Unknown VM host action.')
}
