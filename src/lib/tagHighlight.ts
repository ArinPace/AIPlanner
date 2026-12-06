import type {Occurrence} from '../types'
import {FREE_TIME_TAG_ID,isActualFreeTime} from './freeTime'
export function calendarTagTokens(item:Occurrence){return isActualFreeTime(item)?FREE_TIME_TAG_ID:item.event.tagIds.join(' ')}
