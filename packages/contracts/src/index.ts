import { z } from 'zod';

export const userRoleSchema = z.enum(['platform_admin']);
export type UserRole = z.infer<typeof userRoleSchema>;

export const authUserSchema = z.object({
  id: z.uuid(),
  email: z.email(),
  displayName: z.string().min(1),
  role: userRoleSchema,
});
export type AuthUser = z.infer<typeof authUserSchema>;

export const loginRequestSchema = z.strictObject({
  email: z.email().max(254),
  password: z.string().min(1).max(1024),
  totpCode: z.string().regex(/^\d{6}$/),
});
export type LoginRequest = z.infer<typeof loginRequestSchema>;

export const authSessionSchema = z.object({
  user: authUserSchema,
  csrfToken: z.string().min(1),
});
export type AuthSession = z.infer<typeof authSessionSchema>;

export const organizationNodeSchema: z.ZodType<OrganizationNode> = z.lazy(() =>
  z.object({
    id: z.string().min(1),
    name: z.string().min(1),
    kind: z.enum(['unit', 'position']),
    children: z.array(organizationNodeSchema),
  }),
);
export interface OrganizationNode {
  id: string;
  name: string;
  kind: 'unit' | 'position';
  children: OrganizationNode[];
}

export const organizationTreeSchema = z.object({
  snapshotVersion: z.literal('2026-05-19'),
  source: z.literal('approved-company-structure'),
  roots: z.array(organizationNodeSchema),
});
export type OrganizationTree = z.infer<typeof organizationTreeSchema>;

export const healthSchema = z.object({ status: z.literal('ok') });
export type Health = z.infer<typeof healthSchema>;
