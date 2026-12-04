export type Role = 'ADMIN' | 'DISPATCHER' | 'BILLING' | 'TECH' | 'READ_ONLY';
export type TicketStatus =
  | 'NEW'
  | 'SCHEDULED'
  | 'IN_PROGRESS'
  | 'WAITING_PARTS'
  | 'WAITING_QUOTE'
  | 'RETURN_VISIT'
  | 'COMPLETED'
  | 'CANCELLED';
export type Priority = 'IMMEDIATE' | 'HIGH' | 'NORMAL' | 'LOW';
export type SegmentKind = 'TRAVEL' | 'ONSITE';
export type VisitOutcome = 'CONTINUING' | 'COMPLETED' | 'RETURN_NEEDED' | 'PARTS_ON_ORDER' | 'WAITING_FOR_QUOTE' | 'CANCELLED';

export interface Me {
  id: string;
  email: string;
  name: string;
  role: Role;
  workerId: string | null;
}
export interface Site {
  id: string;
  accountId: string;
  name: string;
  siteNumber?: string | null;
  isMain?: boolean;
  address1?: string | null;
  address2?: string | null;
  city?: string | null;
  state?: string | null;
  zip?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  geofenceEnabled: boolean;
  geofenceRadiusMeters: number;
  serviceChannelLocationId?: number | null;
  regionId?: string | null;
  region?: { id: string; name: string } | null;
  regionalManagerId?: string | null;
  regionalManager?: { id: string; name: string; title: string | null; phone: string | null } | null;
  directorOfOperationsId?: string | null;
  directorOfOperations?: { id: string; name: string; title: string | null; phone: string | null } | null;
  active: boolean;
}
export interface Account {
  id: string;
  number: number;
  name: string;
  kind: 'CUSTOMER' | 'VENDOR' | 'LEAD';
  status: 'ACTIVE' | 'INACTIVE';
  email?: string | null;
  phone?: string | null;
  address1?: string | null;
  address2?: string | null;
  city?: string | null;
  state?: string | null;
  zip?: string | null;
  notes?: string | null;
  country?: string | null;
  billingSameAsMain?: boolean;
  billingName?: string | null;
  billingEmail?: string | null;
  billingAddress1?: string | null;
  billingAddress2?: string | null;
  billingCity?: string | null;
  billingState?: string | null;
  billingZip?: string | null;
  billingCountry?: string | null;
  serviceChannelSubscriberId?: number | null;
  serviceChannelPermission?: 'XML' | 'GPS' | 'BOTH' | null;
  sites?: Site[];
  contacts?: import('@/components/Contacts').Contact[];
}
export interface Worker {
  id: string;
  name: string;
  email?: string | null;
  phone?: string | null;
  type: 'EMPLOYEE' | 'CONTRACTOR';
  active: boolean;
  workMarketUserId?: string | null;
}
export interface Segment {
  id: string;
  kind: SegmentKind;
  startedAt: string;
  endedAt: string | null;
  outsideGeofence: boolean;
  startDistanceMeters: number | null;
  startLocationSource?: 'PHONE' | 'VEHICLE' | null;
  enteredVia: 'MOBILE_APP' | 'OFFICE' | 'WORKMARKET' | 'SERVICECHANNEL';
}
export interface Visit {
  id: string;
  ticketId: string;
  workerId: string;
  worker: Worker;
  scheduledStart: string | null;
  scheduledEnd: string | null;
  outcome: VisitOutcome | null;
  closedAt: string | null;
  segments: Segment[];
  notes?: string | null;
}
export interface Charge {
  id: string;
  date: string;
  description: string;
  quantity: string;
  unitPrice: string;
  billable: boolean;
  stage: 'DRAFT' | 'APPROVED' | 'BILLED';
  item: { code: string; name: string };
}
export interface Note {
  id: string;
  body: string;
  visibility: 'INTERNAL' | 'CUSTOMER' | 'SERVICECHANNEL';
  createdAt: string;
}
export interface Ticket {
  id: string;
  number: number;
  accountId: string;
  siteId: string | null;
  title: string;
  description: string | null;
  resolution: string | null;
  status: TicketStatus;
  priority: Priority;
  source: string;
  dueAt: string | null;
  serviceChannelWorkOrderId: number | null;
  notToExceed: string | null;
  createdAt: string;
  completedAt: string | null;
  account: { id: string; name: string };
  site: { id: string; name: string; city?: string | null; regionalManagerId?: string | null; directorOfOperationsId?: string | null } | null;
  contactId?: string | null;
  contact?: Pick<import('@/components/Contacts').Contact, 'id' | 'name' | 'title' | 'email' | 'phone' | 'phones' | 'emails'> | null;
}
export interface TicketDetail extends Ticket {
  visits: Visit[];
  charges: Charge[];
  notes: Note[];
}
export interface DispatchVisit extends Visit {
  ticket: Pick<Ticket, 'id' | 'number' | 'title' | 'status' | 'priority' | 'serviceChannelWorkOrderId' | 'account' | 'site'>;
}
export interface Vehicle {
  id: string;
  externalId: string;
  name: string;
  active: boolean;
  workerId: string | null;
  worker: { id: string; name: string; type: Worker['type'] } | null;
  lastLatitude: number | null;
  lastLongitude: number | null;
  lastSpeed: number | null;
  lastHeading: number | null;
  lastReportedAt: string | null;
  lastSyncedAt: string | null;
}
export interface GpsStatus {
  configured: boolean;
  polling: boolean;
  pollSeconds: number;
  lastSyncAt: string | null;
  lastResult: { vehicles: number; newPoints: number } | null;
  lastError: string | null;
}
export interface Region {
  id: string;
  name: string;
  active: boolean;
  sortOrder: number;
  _count?: { sites: number };
}
