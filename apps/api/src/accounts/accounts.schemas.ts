import { z } from 'zod';

const address = {
  address1: z.string().max(200).optional(),
  address2: z.string().max(200).optional(),
  city: z.string().max(100).optional(),
  state: z.string().max(50).optional(),
  zip: z.string().max(20).optional(),
};

export const createAccountSchema = z.object({
  name: z.string().min(1).max(200),
  kind: z.enum(['CUSTOMER', 'VENDOR', 'LEAD']).default('CUSTOMER'),
  email: z.string().email().optional(),
  phone: z.string().max(50).optional(),
  ...address,
  country: z.string().max(100).optional(),
  billingSameAsMain: z.boolean().optional(),
  /// Attention line on invoices, e.g. "Accounts Payable".
  billingName: z.string().max(200).optional(),
  billingEmail: z.string().email().optional(),
  billingAddress1: z.string().max(200).optional(),
  billingAddress2: z.string().max(200).optional(),
  billingCity: z.string().max(100).optional(),
  billingState: z.string().max(50).optional(),
  billingZip: z.string().max(20).optional(),
  billingCountry: z.string().max(100).optional(),
  notes: z.string().max(10000).optional(),
  taxable: z.boolean().optional(),
  serviceChannelSubscriberId: z.number().int().positive().optional(),
  serviceChannelPermission: z.enum(['XML', 'GPS', 'BOTH']).optional(),
  customFields: z.record(z.unknown()).optional(),
});
export type CreateAccountInput = z.infer<typeof createAccountSchema>;

/** Optional text fields can be cleared on update by sending null. */
const CLEARABLE = [
  'email', 'phone', 'address1', 'address2', 'city', 'state', 'zip', 'country', 'notes',
  'billingName', 'billingEmail', 'billingAddress1', 'billingAddress2', 'billingCity', 'billingState', 'billingZip', 'billingCountry',
  'serviceChannelSubscriberId', 'serviceChannelPermission',
] as const;
const createShape = createAccountSchema.shape;
export const updateAccountSchema = createAccountSchema
  .partial()
  .extend(Object.fromEntries(CLEARABLE.map((k) => [k, createShape[k].unwrap().nullable().optional()])) as {
    [K in (typeof CLEARABLE)[number]]: z.ZodOptional<z.ZodNullable<ReturnType<(typeof createShape)[K]['unwrap']>>>;
  })
  .extend({ status: z.enum(['ACTIVE', 'INACTIVE']).optional() });
export type UpdateAccountInput = z.infer<typeof updateAccountSchema>;

export const listAccountsSchema = z.object({
  q: z.string().max(200).optional(),
  kind: z.enum(['CUSTOMER', 'VENDOR', 'LEAD']).optional(),
  take: z.coerce.number().int().min(1).max(200).default(50),
  skip: z.coerce.number().int().min(0).default(0),
});
export type ListAccountsInput = z.infer<typeof listAccountsSchema>;

export const createSiteSchema = z.object({
  name: z.string().min(1).max(200),
  /// The client's own site or store ID.
  siteNumber: z.string().trim().min(1).max(50).optional(),
  ...address,
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  geofenceEnabled: z.boolean().optional(),
  geofenceRadiusMeters: z.number().int().min(25).max(5000).optional(),
  serviceChannelLocationId: z.number().int().positive().optional(),
  notes: z.string().max(10000).optional(),
});
export type CreateSiteInput = z.infer<typeof createSiteSchema>;

export const updateSiteSchema = createSiteSchema
  .partial()
  .extend({ siteNumber: z.string().trim().min(1).max(50).nullable().optional(), active: z.boolean().optional() });
export type UpdateSiteInput = z.infer<typeof updateSiteSchema>;
