/**
 * Check-in rules confirmed by Peter (2 Dec 2026):
 * - A work order (ticket) has one or more visits: one per site trip, any number per day.
 * - Each visit has a travel segment and an on-site segment, each with its own check-in and check-out.
 * - Travel and on-site time each become their own draft charge.
 * - Office staff can check WorkMarket contractors in and out on their behalf.
 */

export const SEGMENT_KINDS = ['TRAVEL', 'ONSITE'] as const;
export type SegmentKind = (typeof SEGMENT_KINDS)[number];

export const VISIT_OUTCOMES = [
  'CONTINUING',
  'COMPLETED',
  'RETURN_NEEDED',
  'PARTS_ON_ORDER',
  'WAITING_FOR_QUOTE',
  'CANCELLED',
] as const;
export type VisitOutcome = (typeof VISIT_OUTCOMES)[number];

export interface SegmentState {
  kind: SegmentKind;
  startedAt: Date;
  endedAt: Date | null;
}

export class CheckInRuleError extends Error {
  constructor(
    public readonly code:
      | 'SEGMENT_ALREADY_OPEN'
      | 'NO_OPEN_SEGMENT'
      | 'VISIT_CLOSED'
      | 'END_BEFORE_START'
      | 'FUTURE_TIME'
      | 'ONSITE_OUTCOME_REQUIRED',
    message: string,
  ) {
    super(message);
    this.name = 'CheckInRuleError';
  }
}

/** Allowed clock skew for times sent from phones or typed by office staff. */
const FUTURE_TOLERANCE_MS = 5 * 60 * 1000;

export function assertCanStartSegment(
  segments: SegmentState[],
  visitClosed: boolean,
  at: Date,
  now: Date = new Date(),
): void {
  if (visitClosed) throw new CheckInRuleError('VISIT_CLOSED', 'This visit is already closed.');
  if (at.getTime() > now.getTime() + FUTURE_TOLERANCE_MS) {
    throw new CheckInRuleError('FUTURE_TIME', 'Check-in time cannot be in the future.');
  }
  const open = segments.find((s) => s.endedAt === null);
  if (open) {
    throw new CheckInRuleError(
      'SEGMENT_ALREADY_OPEN',
      `A ${open.kind.toLowerCase()} segment is still open; check out of it first.`,
    );
  }
}

export function assertCanEndSegment(
  segments: SegmentState[],
  kind: SegmentKind,
  at: Date,
  outcome: VisitOutcome | undefined,
  now: Date = new Date(),
): SegmentState {
  const open = segments.find((s) => s.endedAt === null && s.kind === kind);
  if (!open) {
    throw new CheckInRuleError('NO_OPEN_SEGMENT', `There is no open ${kind.toLowerCase()} segment.`);
  }
  if (at.getTime() < open.startedAt.getTime()) {
    throw new CheckInRuleError('END_BEFORE_START', 'Check-out time is before the check-in time.');
  }
  if (at.getTime() > now.getTime() + FUTURE_TOLERANCE_MS) {
    throw new CheckInRuleError('FUTURE_TIME', 'Check-out time cannot be in the future.');
  }
  if (kind === 'ONSITE' && !outcome) {
    throw new CheckInRuleError('ONSITE_OUTCOME_REQUIRED', 'Choose how the visit ended when checking out on site.');
  }
  return open;
}

/**
 * Hours between two times, rounded up to the billing increment (default 15 minutes).
 * Seconds are rounded to the nearest minute first, so 90 minutes and 2 seconds bills as 1.5 h.
 */
export function billableHours(start: Date, end: Date, incrementMinutes = 15): number {
  const minutes = Math.max(0, Math.round((end.getTime() - start.getTime()) / 60000));
  if (minutes === 0) return 0;
  const rounded = Math.ceil(minutes / incrementMinutes) * incrementMinutes;
  return rounded / 60;
}

export const TICKET_STATUSES = [
  'NEW',
  'SCHEDULED',
  'IN_PROGRESS',
  'WAITING_PARTS',
  'WAITING_QUOTE',
  'RETURN_VISIT',
  'COMPLETED',
  'CANCELLED',
] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

/** Ticket status after an on-site check-out, from the visit's outcome. */
export function ticketStatusAfterVisit(outcome: VisitOutcome): TicketStatus {
  switch (outcome) {
    case 'COMPLETED':
      return 'COMPLETED';
    case 'RETURN_NEEDED':
      return 'RETURN_VISIT';
    case 'PARTS_ON_ORDER':
      return 'WAITING_PARTS';
    case 'WAITING_FOR_QUOTE':
      return 'WAITING_QUOTE';
    case 'CONTINUING':
      return 'IN_PROGRESS';
    case 'CANCELLED':
      // The tech left without doing the work; someone has to go back.
      return 'RETURN_VISIT';
  }
}
