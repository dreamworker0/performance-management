import { z } from 'zod';
import { timestampSchema } from './timestamp';

export const userRoleSchema = z.enum(['employee', 'admin', 'superAdmin', 'teamLeader', 'instructor']);

export const userSchema = z.object({
    id: z.string().catch(''),
    uid: z.string().optional().catch(''),
    name: z.string().catch('-'),
    email: z.string().catch(''),
    role: userRoleSchema.catch('employee'),
    organizationId: z.string().nullable().catch(null),
    organizationStatus: z.string().optional().catch(''),
    theme: z.enum(['light', 'dark']).optional().catch(undefined),
    status: z.enum(['active', 'disabled']).optional().catch('active'),
    photoURL: z.string().optional().catch(''),
    phone: z.string().optional().catch(''),
    welcomeDismissed: z.boolean().optional().catch(undefined),
    createdAt: timestampSchema.optional().catch(undefined),
    disabledAt: timestampSchema.optional().catch(undefined),
    promotedAt: timestampSchema.optional().catch(undefined),
    teamId: z.string().nullable().optional().catch(null),
    teamName: z.string().optional().catch(''),
});

export type UserSchemaType = z.infer<typeof userSchema>;
