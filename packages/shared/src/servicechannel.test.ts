import { buildCheckIn, buildCheckOut, canSendExplicitTime, ScMappingError } from './servicechannel';

const at = new Date('2026-12-03T14:05:00Z');
const pos = { lat: 40.7, lng: -74 };

describe('buildCheckIn', () => {
  it('uses WorkTypeId 2 for travel and 1 for on site', () => {
    expect(buildCheckIn({ kind: 'TRAVEL', at, permission: 'XML' }).WorkTypeId).toBe(2);
    expect(buildCheckIn({ kind: 'ONSITE', at, permission: 'XML' }).WorkTypeId).toBe(1);
  });

  it('sends an explicit time for XML clients but not GPS clients', () => {
    expect(buildCheckIn({ kind: 'TRAVEL', at, permission: 'XML' }).CheckInTime).toBe('2026-12-03T14:05:00.000Z');
    expect(buildCheckIn({ kind: 'TRAVEL', at, permission: 'GPS' }).CheckInTime).toBeUndefined();
  });

  it('only sends coordinates when the client allows GPS', () => {
    expect(buildCheckIn({ kind: 'TRAVEL', at, permission: 'XML', position: pos }).Latitude).toBeUndefined();
    expect(buildCheckIn({ kind: 'TRAVEL', at, permission: 'BOTH', position: pos }).Latitude).toBe(40.7);
  });
});

describe('buildCheckOut', () => {
  it('maps the visit outcome to PrimaryStatus on site', () => {
    const body = buildCheckOut({ kind: 'ONSITE', at, permission: 'XML', outcome: 'PARTS_ON_ORDER', resolution: 'Ordered compressor' });
    expect(body).toMatchObject({ WorkTypeId: 1, ActionStatus: 'Complete', PrimaryStatus: 'PartsOnOrder', Resolution: 'Ordered compressor' });
  });

  it('needs an outcome to leave site', () => {
    expect(() => buildCheckOut({ kind: 'ONSITE', at, permission: 'XML' })).toThrow(ScMappingError);
  });

  it('allows a pause without an outcome', () => {
    expect(buildCheckOut({ kind: 'ONSITE', at, permission: 'XML', pause: true })).toMatchObject({ ActionStatus: 'Cancel' });
  });

  it('requires a location on travel check-out for GPS clients', () => {
    expect(() => buildCheckOut({ kind: 'TRAVEL', at, permission: 'GPS' })).toThrow(ScMappingError);
    expect(buildCheckOut({ kind: 'TRAVEL', at, permission: 'GPS', position: pos })).toMatchObject({ Latitude: 40.7, Longitude: -74 });
  });
});

describe('canSendExplicitTime', () => {
  it('is false only for GPS-only clients', () => {
    expect(canSendExplicitTime('GPS')).toBe(false);
    expect(canSendExplicitTime('XML')).toBe(true);
    expect(canSendExplicitTime('BOTH')).toBe(true);
  });
});
