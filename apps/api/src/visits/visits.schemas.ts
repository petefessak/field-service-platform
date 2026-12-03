import { z } from 'zod';
import { SEGMENT_KINDS, VISIT_OUTCOMES } from '@platform/shared';

export const createVisitSchema = z.object({
  workerId: z.string().uuid(),
  scheduledStart: z.coerce.date().optional(),
  scheduledEnd: z.coerce.date().optional(),
  notes: z.string().max(10000).optional(),
});
export type CreateVisitInput = z.infer<typeof createVisitSchema>;

/** Dispatch board moves: another tech, another time, or back to "not scheduled" (null). */
export const moveVisitSchema = z
  .object({
    workerId: z.string().uuid().optional(),
    scheduledStart: z.coerce.date().nullable().optional(),
    scheduledEnd: z.coerce.date().nullable().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to change.' });
export type MoveVisitInput = z.infer<typeof moveVisitSchema>;

const position = {
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
};

/**
 * `at` is optional from the phone (defaults to now) but required when office staff enter time
 * for someone else, because they are usually entering it a few minutes late.
 */
const segmentBase = z.object({
  kind: z.enum(SEGMENT_KINDS),
  at: z.coerce.date().optional(),
  ...position,
  channel: z.enum(['MOBILE_APP', 'OFFICE']).default('MOBILE_APP'),
  clientRequestId: z.string().min(8).max(100).optional(),
});

export const startSegmentSchema = segmentBase.refine((v) => v.channel !== 'OFFICE' || v.at, {
  message: 'Office entries must include the actual time (at).',
  path: ['at'],
});
export type StartSegmentInput = z.infer<typeof startSegmentSchema>;

export const endSegmentSchema = segmentBase
  .extend({
    outcome: z.enum(VISIT_OUTCOMES).optional(),
    resolution: z.string().max(20000).optional(),
    signatureName: z.string().max(200).optional(),
  })
  .refine((v) => v.channel !== 'OFFICE' || v.at, {
    message: 'Office entries must include the actual time (at).',
    path: ['at'],
  });
export type EndSegmentInput = z.infer<typeof endSegmentSchema>;
