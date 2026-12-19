import { addDays, daysBetween } from './date';

/** Weekday index used by programmes: 0 is Monday, matching `weekStartKey`. */
export const WEEKDAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
export const WEEKDAY_LONG = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
] as const;

export interface ProgrammeDay {
  /** 0 = Monday … 6 = Sunday. */
  weekday: number;
  /** The routine to start on that weekday. */
  routineId: string;
}

/** A multi-week plan that puts a routine on chosen weekdays. */
export interface Programme {
  id: string;
  name: string;
  /** Monday date key of week 1. */
  start: string;
  /** Length in weeks, 1–52. */
  weeks: number;
  days: ProgrammeDay[];
  active: boolean;
  createdAt: number;
  at: number;
}

export interface ProgrammeSession {
  date: string;
  templateId?: string;
}

export interface ProgrammeDayStatus {
  date: string;
  weekday: number;
  routineId: string;
  done: boolean;
}

export interface ProgrammeStatus {
  state: 'upcoming' | 'active' | 'ended';
  /** 1-based week shown for this status (the first week before the start, the last week after the end). */
  week: number;
  weeks: number;
  start: string;
  /** Last day of the programme. */
  end: string;
  /** Monday of the week shown in `thisWeek`. */
  weekStart: string;
  /** The planned days of the shown week, Monday first, with a done mark. */
  thisWeek: ProgrammeDayStatus[];
  sessionsDone: number;
  sessionsTotal: number;
  daysDone: number;
  daysPlanned: number;
}

/** Last calendar day of a programme (inclusive). */
export function programmeEnd(programme: Pick<Programme, 'start' | 'weeks'>): string {
  return addDays(programme.start, programme.weeks * 7 - 1);
}

/**
 * Where a programme stands on a date. A day is done only when a strength
 * session saved on that exact date is linked to the planned routine; a
 * different routine or an unlinked session does not count.
 */
export function programmeStatus(
  programme: Programme,
  sessions: ProgrammeSession[],
  today: string
): ProgrammeStatus {
  const start = programme.start;
  const end = programmeEnd(programme);
  const totalDays = programme.weeks * 7;
  const offset = daysBetween(start, today);
  const state: ProgrammeStatus['state'] =
    offset < 0 ? 'upcoming' : offset >= totalDays ? 'ended' : 'active';
  const week = offset < 0 ? 1 : Math.min(programme.weeks, Math.floor(offset / 7) + 1);
  const weekStart = addDays(start, (week - 1) * 7);

  const logged = new Set<string>();
  for (const session of sessions) {
    if (session.templateId) logged.add(`${session.date}|${session.templateId}`);
  }
  const isDone = (date: string, routineId: string): boolean => logged.has(`${date}|${routineId}`);
  const sortedDays = [...programme.days].sort((a, b) => a.weekday - b.weekday);

  const thisWeek: ProgrammeDayStatus[] = sortedDays.map((day) => {
    const date = addDays(weekStart, day.weekday);
    return { date, weekday: day.weekday, routineId: day.routineId, done: isDone(date, day.routineId) };
  });

  let sessionsDone = 0;
  for (let index = 0; index < programme.weeks; index++) {
    for (const day of sortedDays) {
      if (isDone(addDays(start, index * 7 + day.weekday), day.routineId)) sessionsDone++;
    }
  }

  return {
    state,
    week,
    weeks: programme.weeks,
    start,
    end,
    weekStart,
    thisWeek,
    sessionsDone,
    sessionsTotal: programme.weeks * sortedDays.length,
    daysDone: thisWeek.filter((day) => day.done).length,
    daysPlanned: thisWeek.length,
  };
}
