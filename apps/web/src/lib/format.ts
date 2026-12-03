import type { Priority, TicketStatus, VisitOutcome } from './types';

export const STATUS_LABEL: Record<TicketStatus, string> = {
  NEW: 'New',
  SCHEDULED: 'Scheduled',
  IN_PROGRESS: 'In progress',
  WAITING_PARTS: 'Waiting for parts',
  WAITING_QUOTE: 'Waiting for quote',
  RETURN_VISIT: 'Return visit needed',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
};
export const PRIORITY_LABEL: Record<Priority, string> = {
  IMMEDIATE: 'Immediate',
  HIGH: 'High',
  NORMAL: 'Normal',
  LOW: 'Low',
};
export const OUTCOME_LABEL: Record<VisitOutcome, string> = {
  COMPLETED: 'Completed',
  CONTINUING: 'Continuing tomorrow',
  RETURN_NEEDED: 'Return visit needed',
  PARTS_ON_ORDER: 'Parts on order',
  WAITING_FOR_QUOTE: 'Waiting for quote',
  CANCELLED: 'Could not do the work',
};

const dt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const d = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const t = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' });

export const fmtDateTime = (iso: string | null | undefined) => (iso ? dt.format(new Date(iso)) : '');
export const fmtDate = (iso: string | null | undefined) => (iso ? d.format(new Date(iso)) : '');
export const fmtTime = (iso: string | null | undefined) => (iso ? t.format(new Date(iso)) : '');
export const money = (v: string | number) =>
  Number(v).toLocaleString('en-US', { style: 'currency', currency: 'USD' });

/** Value for an <input type="datetime-local"> in the browser's time zone. */
export function toLocalInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
export const fromLocalInput = (v: string) => new Date(v).toISOString();

export function minutesBetween(a: string, b: string | null): number {
  return Math.round(((b ? new Date(b) : new Date()).getTime() - new Date(a).getTime()) / 60000);
}
export const fmtMinutes = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`);

/** "3 min ago" style age of a timestamp. */
export function ago(iso: string | null | undefined): string {
  if (!iso) return 'never';
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (m < 48 * 60) return `${Math.round(m / 60)} h ago`;
  return fmtDate(iso);
}
/** Moving or parked, from the truck's last report. A report older than 30 minutes is shown as stale. */
export function truckState(v: { lastSpeed: number | null; lastReportedAt: string | null }): { label: string; cls: string } {
  if (!v.lastReportedAt) return { label: 'No position yet', cls: 'CANCELLED' };
  const stale = Date.now() - new Date(v.lastReportedAt).getTime() > 30 * 60000;
  if (stale) return { label: `Last seen ${ago(v.lastReportedAt)}`, cls: 'CANCELLED' };
  return (v.lastSpeed ?? 0) > 3 ? { label: `Driving ${Math.round(v.lastSpeed ?? 0)} mph`, cls: 'IN_PROGRESS' } : { label: 'Parked', cls: 'COMPLETED' };
}
export const mapLink = (lat: number, lng: number) => `https://www.google.com/maps?q=${lat},${lng}`;
