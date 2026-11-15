import { z } from 'zod';

export const userRoleSchema = z.enum(['platform_admin', 'hr_specialist']);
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

export const employeeStatusSchema = z.enum(['candidate', 'active', 'on_leave', 'suspended', 'terminated']);
export const employeeSummarySchema = z.object({
  id: z.uuid(), fullName: z.string(), status: employeeStatusSchema,
  primaryPositionName: z.string().nullable(), totalFte: z.number(), secondaryCount: z.number().int(),
});
export const employeeListSchema = z.object({ items: z.array(employeeSummarySchema), total: z.number().int(), limit: z.number().int(), offset: z.number().int() });
export type EmployeeList = z.infer<typeof employeeListSchema>;

export const appointmentSchema = z.object({
  id: z.uuid(), kind: z.enum(['primary', 'secondary']), positionId: z.string(), positionName: z.string(),
  fte: z.number(), effectiveFrom: z.iso.date(), effectiveTo: z.iso.date().nullable(), status: z.literal('planned'),
});
export const employeeDetailSchema = z.object({
  employee: z.object({
    id: z.uuid(), fullName: z.string(), status: employeeStatusSchema, birthDate: z.iso.date(),
    inn: z.string().nullable(), passportSeries: z.string().nullable(), passportNumber: z.string().nullable(),
  }),
  assignments: z.array(appointmentSchema),
});
export type EmployeeDetail = z.infer<typeof employeeDetailSchema>;

export const hireDraftRequestSchema = z.strictObject({
  type: z.literal('hire'),
  employee: z.strictObject({
    lastName: z.string().trim().min(1).max(120), firstName: z.string().trim().min(1).max(120),
    middleName: z.string().trim().max(120).optional(), birthDate: z.iso.date(),
    inn: z.string().trim().max(32).optional(), passportSeries: z.string().trim().max(32).optional(),
    passportNumber: z.string().trim().max(32).optional(),
  }),
  assignments: z.array(z.strictObject({
    kind: z.enum(['primary', 'secondary']), positionId: z.string().min(1),
    fte: z.number().positive().max(1), effectiveFrom: z.iso.date(), effectiveTo: z.iso.date().optional(),
  })).min(1).max(20),
  basis: z.string().trim().min(1).max(2000), confirmNameBirthMatch: z.boolean().optional(),
});
export type HireDraftRequest = z.infer<typeof hireDraftRequestSchema>;
export const hireDraftResponseSchema = z.object({ draftId: z.uuid(), employeeId: z.uuid(), status: z.literal('draft') });
export type HireDraftResponse = z.infer<typeof hireDraftResponseSchema>;
