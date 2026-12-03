import { checkGeofence, distanceMeters } from './geo';

describe('distanceMeters', () => {
  it('is zero for the same point', () => {
    expect(distanceMeters({ lat: 40.7, lng: -74 }, { lat: 40.7, lng: -74 })).toBe(0);
  });

  it('matches a known distance within 1%', () => {
    // Times Square to the Empire State Building is about 1.0 km.
    const d = distanceMeters({ lat: 40.758, lng: -73.9855 }, { lat: 40.7484, lng: -73.9857 });
    expect(d).toBeGreaterThan(1050);
    expect(d).toBeLessThan(1090);
  });
});

describe('checkGeofence', () => {
  const site = { lat: 40.758, lng: -73.9855 };

  it('skips the check when geofencing is off for the site', () => {
    expect(checkGeofence({ enabled: false, center: site, radiusMeters: 200 }, site)).toEqual({
      checked: false,
      reason: 'disabled',
    });
  });

  it('skips the check when the phone sent no location', () => {
    expect(checkGeofence({ enabled: true, center: site, radiusMeters: 200 }, null)).toEqual({
      checked: false,
      reason: 'no-device-location',
    });
  });

  it('flags an arrival outside the radius', () => {
    const r = checkGeofence({ enabled: true, center: site, radiusMeters: 200 }, { lat: 40.7484, lng: -73.9857 });
    expect(r).toMatchObject({ checked: true, inside: false });
  });

  it('accepts an arrival inside the radius', () => {
    const r = checkGeofence({ enabled: true, center: site, radiusMeters: 200 }, { lat: 40.7585, lng: -73.9856 });
    expect(r).toMatchObject({ checked: true, inside: true });
  });
});
