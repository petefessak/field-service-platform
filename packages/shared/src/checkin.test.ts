import {
  assertCanEndSegment,
  assertCanStartSegment,
  billableHours,
  CheckInRuleError,
  SegmentState,
  ticketStatusAfterVisit,
} from './checkin';

const now = new Date('2026-12-03T15:00:00Z');
const t = (iso: string) => new Date(iso);

describe('starting a segment', () => {
  it('allows travel on a fresh visit', () => {
    expect(() => assertCanStartSegment([], false, t('2026-12-03T14:00:00Z'), now)).not.toThrow();
  });

  it('refuses while another segment is open', () => {
    const open: SegmentState[] = [{ kind: 'TRAVEL', startedAt: t('2026-12-03T13:00:00Z'), endedAt: null }];
    expect(() => assertCanStartSegment(open, false, t('2026-12-03T14:00:00Z'), now)).toThrow(
      expect.objectContaining({ code: 'SEGMENT_ALREADY_OPEN' }),
    );
  });

  it('refuses on a closed visit', () => {
    expect(() => assertCanStartSegment([], true, t('2026-12-03T14:00:00Z'), now)).toThrow(CheckInRuleError);
  });

  it('refuses a time more than 5 minutes in the future', () => {
    expect(() => assertCanStartSegment([], false, t('2026-12-03T15:10:00Z'), now)).toThrow(
      expect.objectContaining({ code: 'FUTURE_TIME' }),
    );
  });

  it('allows several visits in one day by starting again after a closed segment', () => {
    const done: SegmentState[] = [
      { kind: 'TRAVEL', startedAt: t('2026-12-03T08:00:00Z'), endedAt: t('2026-12-03T08:30:00Z') },
      { kind: 'ONSITE', startedAt: t('2026-12-03T08:30:00Z'), endedAt: t('2026-12-03T10:00:00Z') },
    ];
    expect(() => assertCanStartSegment(done, false, t('2026-12-03T13:00:00Z'), now)).not.toThrow();
  });
});

describe('ending a segment', () => {
  const travel: SegmentState = { kind: 'TRAVEL', startedAt: t('2026-12-03T13:00:00Z'), endedAt: null };

  it('returns the open segment', () => {
    expect(assertCanEndSegment([travel], 'TRAVEL', t('2026-12-03T13:40:00Z'), undefined, now)).toBe(travel);
  });

  it('refuses when no segment of that kind is open', () => {
    expect(() => assertCanEndSegment([travel], 'ONSITE', t('2026-12-03T13:40:00Z'), 'COMPLETED', now)).toThrow(
      expect.objectContaining({ code: 'NO_OPEN_SEGMENT' }),
    );
  });

  it('refuses an end before the start', () => {
    expect(() => assertCanEndSegment([travel], 'TRAVEL', t('2026-12-03T12:00:00Z'), undefined, now)).toThrow(
      expect.objectContaining({ code: 'END_BEFORE_START' }),
    );
  });

  it('requires an outcome when leaving site', () => {
    const onsite: SegmentState = { kind: 'ONSITE', startedAt: t('2026-12-03T13:00:00Z'), endedAt: null };
    expect(() => assertCanEndSegment([onsite], 'ONSITE', t('2026-12-03T14:00:00Z'), undefined, now)).toThrow(
      expect.objectContaining({ code: 'ONSITE_OUTCOME_REQUIRED' }),
    );
  });
});

describe('billableHours', () => {
  it('rounds up to 15 minutes', () => {
    expect(billableHours(t('2026-12-03T13:00:00Z'), t('2026-12-03T13:31:00Z'))).toBe(0.75);
  });
  it('ignores stray seconds', () => {
    expect(billableHours(t('2026-12-03T13:00:00Z'), t('2026-12-03T14:30:02Z'))).toBe(1.5);
  });
  it('is zero for no time', () => {
    expect(billableHours(t('2026-12-03T13:00:00Z'), t('2026-12-03T13:00:00Z'))).toBe(0);
  });
});

describe('ticketStatusAfterVisit', () => {
  it.each([
    ['COMPLETED', 'COMPLETED'],
    ['RETURN_NEEDED', 'RETURN_VISIT'],
    ['PARTS_ON_ORDER', 'WAITING_PARTS'],
    ['WAITING_FOR_QUOTE', 'WAITING_QUOTE'],
    ['CONTINUING', 'IN_PROGRESS'],
    ['CANCELLED', 'RETURN_VISIT'],
  ] as const)('%s -> %s', (outcome, status) => {
    expect(ticketStatusAfterVisit(outcome)).toBe(status);
  });
});
