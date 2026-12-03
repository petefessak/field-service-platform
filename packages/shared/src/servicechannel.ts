/**
 * Maps our check-in events to ServiceChannel's universal check-in/out API.
 *
 * Sources (read 2 Dec 2026):
 * - https://developer.servicechannel.com/guides/checkin/provider-check-in-out/
 * - https://developer.servicechannel.com/guides/checkin/travel-check-in-out/
 *
 * POST /workorders/{workorderId}/universalCheckIn
 * POST /workorders/{workorderId}/universalCheckOut
 * WorkTypeId 1 = repair (on site), 2 = travel. Use the same UserId for a pair.
 * Which fields may be sent depends on the check-in permission each client (subscriber) grants:
 *   XML  -> explicit times allowed; no coordinates on travel check-out.
 *   GPS  -> no explicit times; coordinates required on travel check-out (within the client's range).
 *   BOTH -> times and coordinates both optional.
 */
import type { SegmentKind, VisitOutcome } from './checkin';

export type ScCheckInPermission = 'XML' | 'GPS' | 'BOTH';

export const SC_WORK_TYPE = { ONSITE: 1, TRAVEL: 2 } as const;

export type ScPrimaryStatus =
  | 'NoStatusChange'
  | 'InProgress'
  | 'WaitingForQuote'
  | 'PartsOnOrder'
  | 'Incomplete'
  | 'Completed';

export interface ScCheckInBody {
  WorkTypeId: number;
  UserId?: number;
  TechsCount?: number;
  CheckInTime?: string;
  Latitude?: number;
  Longitude?: number;
}

export interface ScCheckOutBody {
  WorkTypeId: number;
  UserId?: number;
  ActionStatus: 'Complete' | 'Cancel';
  PrimaryStatus?: ScPrimaryStatus;
  Resolution?: string;
  CheckOutTime?: string;
  Latitude?: number;
  Longitude?: number;
}

export class ScMappingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ScMappingError';
  }
}

export function primaryStatusFor(outcome: VisitOutcome): ScPrimaryStatus {
  switch (outcome) {
    case 'COMPLETED':
      return 'Completed';
    case 'PARTS_ON_ORDER':
      return 'PartsOnOrder';
    case 'WAITING_FOR_QUOTE':
      return 'WaitingForQuote';
    case 'RETURN_NEEDED':
    case 'CANCELLED':
      return 'Incomplete';
    case 'CONTINUING':
      return 'InProgress';
  }
}

interface CommonInput {
  kind: SegmentKind;
  at: Date;
  permission: ScCheckInPermission;
  scUserId?: number;
  position?: { lat: number; lng: number } | null;
}

export function buildCheckIn(input: CommonInput & { techsCount?: number }): ScCheckInBody {
  const body: ScCheckInBody = { WorkTypeId: SC_WORK_TYPE[input.kind] };
  if (input.scUserId !== undefined) body.UserId = input.scUserId;
  if (input.techsCount && input.techsCount > 1) body.TechsCount = input.techsCount;
  if (input.permission !== 'GPS') body.CheckInTime = input.at.toISOString();
  if (input.position && input.permission !== 'XML') {
    body.Latitude = input.position.lat;
    body.Longitude = input.position.lng;
  }
  return body;
}

export function buildCheckOut(
  input: CommonInput & { outcome?: VisitOutcome; resolution?: string; pause?: boolean },
): ScCheckOutBody {
  const body: ScCheckOutBody = {
    WorkTypeId: SC_WORK_TYPE[input.kind],
    ActionStatus: input.pause ? 'Cancel' : 'Complete',
  };
  if (input.scUserId !== undefined) body.UserId = input.scUserId;
  if (input.permission !== 'GPS') body.CheckOutTime = input.at.toISOString();

  if (input.kind === 'ONSITE' && !input.pause) {
    if (!input.outcome) throw new ScMappingError('An on-site check-out needs a visit outcome.');
    body.PrimaryStatus = primaryStatusFor(input.outcome);
    if (input.resolution) body.Resolution = input.resolution;
  }

  const needsCoords = input.kind === 'TRAVEL' && input.permission === 'GPS' && !input.pause;
  if (needsCoords && !input.position) {
    throw new ScMappingError(
      'This client uses GPS check-in, so ServiceChannel needs the tech location on travel check-out.',
    );
  }
  if (input.position && input.permission !== 'XML') {
    body.Latitude = input.position.lat;
    body.Longitude = input.position.lng;
  }
  return body;
}

/** Office staff entering a contractor's time after the fact needs explicit times, which GPS-only clients reject. */
export function canSendExplicitTime(permission: ScCheckInPermission): boolean {
  return permission !== 'GPS';
}
