import { z } from 'zod';
import { TICKET_STATUSES } from '@platform/shared';

export const createTicketSchema = z.object({
  accountId: z.string().uuid(),
  siteId: z.string().uuid().optional(),
  contactId: z.string().uuid().optional(),
  contractId: z.string().uuid().optional(),
  assetId: z.string().uuid().optional(),
  managerId: z.string().uuid().optional(),
  title: z.string().min(1).max(300),
  description: z.string().max(20000).optional(),
  priority: z.enum(['IMMEDIATE', 'HIGH', 'NORMAL', 'LOW']).default('NORMAL'),
  source: z.enum(['MANUAL', 'EMAIL', 'PORTAL', 'PHONE', 'SERVICECHANNEL', 'RECURRING']).default('MANUAL'),
  dueAt: z.coerce.date().optional(),
  serviceChannelWorkOrderId: z.number().int().positive().optional(),
  notToExceed: z.number().nonnegative().optional(),
  customFields: z.record(z.unknown()).optional(),
});
export type CreateTicketInput = z.infer<typeof createTicketSchema>;

export const updateTicketSchema = createTicketSchema
  .omit({ accountId: true, source: true })
  .partial()
  .extend({
    status: z.enum(TICKET_STATUSES).optional(),
    resolution: z.string().max(20000).optional(),
    /// null removes the ticket's contact.
    contactId: z.string().uuid().nullable().optional(),
  });
export type UpdateTicketInput = z.infer<typeof updateTicketSchema>;

export const listTicketsSchema = z.object({
  status: z.enum(TICKET_STATUSES).optional(),
  accountId: z.string().uuid().optional(),
  siteId: z.string().uuid().optional(),
  serviceChannelWorkOrderId: z.coerce.number().int().positive().optional(),
  open: z.enum(['true', 'false']).optional(),
  take: z.coerce.number().int().min(1).max(200).default(50),
  skip: z.coerce.number().int().min(0).default(0),
});
export type ListTicketsInput = z.infer<typeof listTicketsSchema>;

export const createNoteSchema = z.object({
  body: z.string().min(1).max(20000),
  visibility: z.enum(['INTERNAL', 'CUSTOMER', 'SERVICECHANNEL']).default('INTERNAL'),
});
export type CreateNoteInput = z.infer<typeof createNoteSchema>;
