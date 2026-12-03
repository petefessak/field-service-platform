/**
 * OneStep GPS public API (https://track.onestepgps.com/v3/api/public).
 * We only read: GET /device?latest_point=true returns every tracked device with its latest position.
 * The key goes in the `api-key` query parameter (OneStep's documented account-key method) or,
 * with ONESTEPGPS_AUTH=bearer, in an Authorization header.
 */

export interface OneStepDevice {
  externalId: string;
  name: string;
  active: boolean;
  point: { lat: number; lng: number; speed: number | null; heading: number | null; reportedAt: Date } | null;
}

export class OneStepError extends Error {
  constructor(
    message: string,
    public status?: number,
  ) {
    super(message);
  }
}

export interface OneStepConfig {
  apiKey: string;
  baseUrl: string;
  auth: 'query' | 'bearer';
}

export function oneStepConfigFromEnv(env = process.env): OneStepConfig | null {
  const apiKey = env.ONESTEPGPS_API_KEY?.trim();
  if (!apiKey) return null;
  return {
    apiKey,
    baseUrl: (env.ONESTEPGPS_BASE_URL ?? 'https://track.onestepgps.com/v3/api/public').replace(/\/+$/, ''),
    auth: env.ONESTEPGPS_AUTH === 'bearer' ? 'bearer' : 'query',
  };
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null);

/** Turns OneStep's device list into what we store. Devices without a usable position keep point = null. */
export function parseDevices(body: unknown): OneStepDevice[] {
  const list = Array.isArray(body) ? body : (body as { result_list?: unknown })?.result_list;
  if (!Array.isArray(list)) throw new OneStepError('OneStep GPS answered without a device list.');
  const out: OneStepDevice[] = [];
  for (const raw of list as Record<string, unknown>[]) {
    const externalId = typeof raw?.device_id === 'string' ? raw.device_id : null;
    if (!externalId) continue;
    const p = (raw.latest_device_point ?? raw) as Record<string, unknown>;
    const lat = num(p?.lat);
    const lng = num(p?.lng);
    const reportedAt = typeof p?.dt_tracker === 'string' ? new Date(p.dt_tracker) : null;
    const valid = lat !== null && lng !== null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0) && reportedAt && !isNaN(reportedAt.getTime());
    out.push({
      externalId,
      name: (typeof raw.display_name === 'string' && raw.display_name.trim()) || externalId,
      active: raw.active_state === undefined ? true : raw.active_state === 'active',
      point: valid ? { lat: lat!, lng: lng!, speed: num(p.speed), heading: num(p.angle ?? p.heading), reportedAt: reportedAt! } : null,
    });
  }
  return out;
}

export async function fetchDevices(cfg: OneStepConfig, fetchImpl: typeof fetch = fetch): Promise<OneStepDevice[]> {
  const url = new URL(`${cfg.baseUrl}/device`);
  url.searchParams.set('latest_point', 'true');
  const headers: Record<string, string> = { accept: 'application/json' };
  if (cfg.auth === 'bearer') headers.authorization = `Bearer ${cfg.apiKey}`;
  else url.searchParams.set('api-key', cfg.apiKey);

  let res: Response;
  try {
    res = await fetchImpl(url.toString(), { headers, signal: AbortSignal.timeout(20_000) });
  } catch (e) {
    // Never include the URL: it carries the key.
    throw new OneStepError(`Could not reach OneStep GPS (${(e as Error).name}).`);
  }
  if (res.status === 401 || res.status === 403) throw new OneStepError('OneStep GPS refused the API key. Check ONESTEPGPS_API_KEY.', res.status);
  if (res.status === 429) throw new OneStepError('OneStep GPS rate limit reached; will retry on the next sync.', res.status);
  if (!res.ok) throw new OneStepError(`OneStep GPS returned HTTP ${res.status}.`, res.status);
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    throw new OneStepError('OneStep GPS returned something that is not JSON.');
  }
  return parseDevices(body);
}
