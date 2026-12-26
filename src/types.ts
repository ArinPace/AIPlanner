export type CalendarView = 'day' | 'week' | 'month' | 'year'

export type RecurrenceFrequency = 'none' | 'daily' | 'weekly' | 'monthly' | 'yearly' | 'custom'

export interface Recurrence {
  customMode?: 'weekdays'|'monthdates'
  monthDays?: number[]
  weekdays?: number[]
  weekStartsOn?: number
  frequency: RecurrenceFrequency
  interval: number
  until: string | null
}

export interface Tag {
  translucent?: boolean
  id: string
  name: string
  color: string
}

export interface CalendarEvent {
  checklistLinks?: {noteId:string;itemId:string;completionReady?:boolean;calendarMirror?:boolean}[]
  completedStarts?: string[]
  detachedFrom?: string
  excludedStarts?: string[]
  inheritedExcludedStarts?: string[]
  mergedEventIds?: string[]
  eventKind?: 'folder'
  folderId?: string | null
  scheduleType?: 'fixed' | 'planned'
  planning?: {kind:'task'|'break'|'buffer'|'routine'|'sleep';taskId?:string;bufferForEventId?:string;locked:boolean}
  id: string
  reminder?: boolean
  difficulty?: number | null
  urgency?: number | null
  title: string
  description: string
  start: string
  end: string
  allDay: boolean
  tagIds: string[]
  recurrence: Recurrence
  agentSnapshot?: string
}

export interface Occurrence {
  folderOccurrenceKey?: string
  event: CalendarEvent
  start: Date
  end: Date
}

export interface StoredState {
  resolvedWidgetFeedbackIds?: string[]
  revision?: number
  events: CalendarEvent[]
  tags: Tag[]
  hiddenTagIds: string[]
  zoom?: number
}

export interface EventDraft {
  eventKind?: 'folder'
  folderChildren?: {id:string;draft:EventDraft}[]
  scheduleType?: 'fixed' | 'planned'
  reminder?: boolean
  difficulty?: number | null
  urgency?: number | null
  title: string
  description: string
  date: string
  endDate: string
  startTime: string
  endTime: string
  allDay: boolean
  tagIds: string[]
  recurrence: Recurrence
}
