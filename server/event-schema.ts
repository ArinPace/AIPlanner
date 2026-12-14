import {z} from 'zod'
export const datetime = z.string().max(100).refine(v => /T.*(?:Z|[+-]\d\d:\d\d)$/.test(v) && Number.isFinite(Date.parse(v)), 'Use an ISO datetime with timezone.')
const recurrence = z.object({frequency:z.enum(['none','daily','weekly','monthly','yearly','custom']),interval:z.number().int().min(1).max(1000),customMode:z.enum(['weekdays','monthdates']).optional(),monthDays:z.array(z.number().int().min(1).max(31)).min(1).max(31).optional(),weekStartsOn:z.number().int().min(0).max(6).optional(),weekdays:z.array(z.number().int().min(0).max(6)).min(1).max(7).optional(),until:z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable()}).refine(value=>value.frequency!=='custom'||Boolean(value.customMode==='monthdates'?value.monthDays?.length:value.weekdays?.length),'Custom repeats need weekdays (Sunday=0 through Saturday=6).')
export const eventPatch = {
  id:z.string().min(1).max(100).optional(), revision:z.number().int().nonnegative(),
  title:z.string().trim().min(1).max(300).optional(),description:z.string().max(20000).optional(),
  start:datetime.optional(),end:datetime.optional(),allDay:z.boolean().optional(),reminder:z.boolean().optional(),
  tagIds:z.array(z.string().min(1).max(100)).max(100).optional(),recurrence:recurrence.optional(),
  excludedStarts:z.array(datetime).max(5000).optional(),
  difficulty:z.number().int().min(-1).max(100).nullable().optional(),
  urgency:z.number().int().min(0).max(99).nullable().optional(),
  planningLocked:z.boolean().optional(),
  scheduleType:z.enum(['fixed','planned']).optional(),
  eventKind:z.literal('folder').nullable().optional(),folderId:z.string().min(1).max(100).nullable().optional(),
  activityType:z.enum(['break','buffer']).optional(),bufferForEventId:z.string().min(1).max(100).optional(),
}
