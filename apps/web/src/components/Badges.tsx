import { PRIORITY_LABEL, STATUS_LABEL } from '@/lib/format';
import type { Priority, TicketStatus } from '@/lib/types';

export const StatusBadge = ({ status }: { status: TicketStatus }) => <span className={`badge ${status}`}>{STATUS_LABEL[status]}</span>;
export const PriorityBadge = ({ priority }: { priority: Priority }) =>
  priority === 'NORMAL' || priority === 'LOW' ? <span className="muted">{PRIORITY_LABEL[priority]}</span> : <span className={`badge ${priority}`}>{PRIORITY_LABEL[priority]}</span>;
export const ScBadge = ({ wo }: { wo: number | null | undefined }) => (wo ? <span className="badge sc">SC {wo}</span> : null);
