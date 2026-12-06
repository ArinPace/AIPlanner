import type {Occurrence} from '../types'
import {FREE_TIME_TAG_ID,isFreeTimeRow} from './freeTime'
export function calendarTagTokens(item:Occurrence){return isFreeTimeRow(item)?FREE_TIME_TAG_ID:item.event.tagIds.join(' ')}
