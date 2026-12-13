import { z } from 'zod';

export const userRoleSchema = z.enum(['platform_admin', 'hr_admin', 'hr_specialist', 'general_director', 'department_manager']);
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
  totpCode: z.string().regex(/^\d{6}$/).or(z.literal('')),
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
    status: z.enum(['active', 'reorganized', 'archived']).default('active'),
    effectiveStatus: z.enum(['active', 'reorganized', 'archived']).default('active'),
    children: z.array(organizationNodeSchema),
  }),
);
export interface OrganizationNode {
  id: string;
  name: string;
  kind: 'unit' | 'position';
  status: 'active' | 'reorganized' | 'archived';
  effectiveStatus: 'active' | 'reorganized' | 'archived';
  children: OrganizationNode[];
}

export const organizationTreeSchema = z.object({
  snapshotVersion: z.literal('2026-05-19'),
  source: z.literal('approved-company-structure'),
  roots: z.array(organizationNodeSchema),
});
export type OrganizationTree = z.infer<typeof organizationTreeSchema>;

export const organizationChangeActionSchema=z.enum(['create','archive','restore','rename','move']);
export const organizationChangeStatusSchema=z.enum(['pending_approval','approved','applied','rejected','conflicted']);
export const organizationChangeRequestSchema=z.object({
  id:z.uuid(),nodeId:z.string().min(1),nodeName:z.string().min(1),action:organizationChangeActionSchema,
    newName:z.string().min(1).nullable(),newNameTg:z.string().nullable().default(null),newParentId:z.string().min(1).nullable(),newKind:z.enum(['unit','position']).nullable(),
  status:organizationChangeStatusSchema,effectiveDate:z.iso.date(),basis:z.string().min(1),
  createdByName:z.string().min(1),createdAt:z.iso.datetime(),decidedByName:z.string().nullable(),
  decidedAt:z.iso.datetime().nullable(),rejectionReason:z.string().nullable(),conflictReason:z.string().nullable(),
  orderNumber:z.string().nullable(),orderDate:z.iso.date().nullable(),
});
export const organizationChangeRequestsSchema=z.object({items:z.array(organizationChangeRequestSchema)});
export const createOrganizationChangeRequestSchema=z.strictObject({
    nodeId:z.string().min(1),action:organizationChangeActionSchema,effectiveDate:z.iso.date(),
  newName:z.string().trim().min(2).max(200).optional(),newNameTg:z.string().trim().max(240).optional(),newParentId:z.string().min(1).optional(),
    newKind:z.enum(['unit','position']).optional(),
  basis:z.string().trim().min(3).max(2000),
  idempotencyKey:z.string().trim().min(8).max(128).regex(/^[A-Za-z0-9._-]+$/),
});
export type OrganizationChangeRequest=z.infer<typeof organizationChangeRequestSchema>;
export type CreateOrganizationChangeRequest=z.infer<typeof createOrganizationChangeRequestSchema>;

export const healthSchema = z.object({ status: z.literal('ok') });
export type Health = z.infer<typeof healthSchema>;

export const employeeStatusSchema = z.enum(['incomplete','candidate', 'active', 'on_leave', 'suspended', 'terminated']);
export const employeePrimaryFilterSchema = z.enum(['all','missing','unassigned','pending']);
export type EmployeePrimaryFilter = z.infer<typeof employeePrimaryFilterSchema>;
export const employeePrimaryAssignmentStateSchema = z.enum(['active','planned','ended','missing']);
export const employeeSummarySchema = z.object({
  id: z.uuid(), fullName: z.string(), status: employeeStatusSchema,
  primaryPositionName: z.string().nullable(), totalFte: z.number(), secondaryCount: z.number().int(),
  primaryAssignmentState: employeePrimaryAssignmentStateSchema,
  photo: z.object({ documentId: z.uuid(), url: z.string().min(1) }).nullable(),
});
export const employeeListSchema = z.object({
  items: z.array(employeeSummarySchema), total: z.number().int(), limit: z.number().int(), offset: z.number().int(),
  audit: z.object({
    currentWithoutPrimary: z.number().int().nonnegative(),
    currentUnassigned: z.number().int().nonnegative(),
    currentPendingPrimary: z.number().int().nonnegative(),
  }),
});
export type EmployeeList = z.infer<typeof employeeListSchema>;

export const birthdaysSchema = z.object({
  today: z.iso.date(),
  items: z.array(z.object({
    id: z.uuid(), fullName: z.string().min(1), birthDate: z.iso.date(),
    birthMonthDay: z.string().regex(/^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/),
    nextDate: z.iso.date(), daysUntil: z.number().int().nonnegative(),
  })),
});
export type Birthdays = z.infer<typeof birthdaysSchema>;
export { birthdayInYear, nextBirthday } from './birthdays';

export const appointmentSchema = z.object({
  id: z.uuid(), kind: z.enum(['primary', 'secondary']), positionId: z.string(), positionName: z.string(),
  organizationPath: z.array(z.string()).optional(),
  fte: z.number(), effectiveFrom: z.iso.date(), effectiveTo: z.iso.date().nullable(),
  status: z.enum(['planned', 'active', 'ended', 'cancelled']),
});
export const employeeProfileSchema = z.object({
  fullNameTg: z.string().nullable(),
  nameTg:z.object({lastName:z.string().nullable(),firstName:z.string().nullable(),middleName:z.string().nullable()}),
  work: z.object({
    positionNameTg: z.string().nullable(), phoneOffice: z.string().nullable(), phoneShort: z.string().nullable(),
    email: z.string().nullable(), city: z.string().nullable(), office: z.string().nullable(),
    contractUntil: z.iso.date().nullable(),
  }),
  personal: z.object({
    birthPlace: z.string().nullable(), phoneMobile: z.string().nullable(), phoneMobile2: z.string().nullable(),
    telegram: z.string().nullable(), address: z.string().nullable(), maritalStatus: z.string().nullable(),
    children: z.string().nullable(),
  }),
  restricted: z.object({
    sin: z.string().nullable(), militaryDuty: z.boolean().nullable(), driverLicense: z.string().nullable(),
    badgeIssueDate: z.iso.date().nullable(), badgeValidUntil: z.iso.date().nullable(),
  }),
});
export const employeeDetailSchema = z.object({
  employee: z.object({
    id: z.uuid(), fullName: z.string(), lastName:z.string(), firstName:z.string(), middleName:z.string().nullable(),
    status: employeeStatusSchema, birthDate: z.iso.date().nullable(),
    inn: z.string().nullable(), passportSeries: z.string().nullable(), passportNumber: z.string().nullable(),
  }),
  visibility: z.object({ personal: z.boolean(), sensitive: z.boolean() }),
  actions: z.object({ updateProfile: z.boolean(), manageDocuments: z.boolean() }),
  photo: z.object({ documentId: z.uuid(), url: z.string().min(1) }).nullable(),
  profile: employeeProfileSchema,
  legacyIncomplete: z.object({
    departmentName:z.string().nullable(),positionName:z.string().nullable(),photoPath:z.string().nullable(),
    hireDate:z.iso.date().nullable(),employmentStatus:z.string().nullable(),missingFields:z.array(z.string()),
  }).nullable(),
  assignments: z.array(appointmentSchema),
});
export type EmployeeDetail = z.infer<typeof employeeDetailSchema>;

export const updateEmployeeProfileRequestSchema=z.strictObject({
  reason:z.string().trim().min(3).max(500),
  employee:z.strictObject({
    lastName:z.string().trim().min(1).max(120),firstName:z.string().trim().min(1).max(120),
    middleName:z.string().trim().max(120).nullable(),birthDate:z.iso.date().optional(),
    inn:z.string().trim().max(32).nullable().optional(),passportSeries:z.string().trim().max(32).nullable().optional(),
    passportNumber:z.string().trim().max(32).nullable().optional(),
  }),
  profile:z.strictObject({
    lastNameTg:z.string().trim().max(120).nullable(),firstNameTg:z.string().trim().max(120).nullable(),
    middleNameTg:z.string().trim().max(120).nullable(),positionNameTg:z.string().trim().max(200).nullable(),
    phoneOffice:z.string().trim().max(100).nullable(),phoneShort:z.string().trim().max(50).nullable(),
    workEmail:z.union([z.email().max(254),z.literal('')]).nullable(),workCity:z.string().trim().max(160).nullable(),
    workOffice:z.string().trim().max(160).nullable(),contractUntil:z.iso.date().nullable(),
    personal:z.strictObject({
      birthPlace:z.string().trim().max(500).nullable(),phoneMobile:z.string().trim().max(100).nullable(),
      phoneMobile2:z.string().trim().max(100).nullable(),telegram:z.string().trim().max(100).nullable(),
      address:z.string().trim().max(1000).nullable(),maritalStatus:z.string().trim().max(120).nullable(),
      children:z.string().trim().max(1000).nullable(),
    }).optional(),
    restricted:z.strictObject({
      sin:z.string().trim().max(100).nullable(),militaryDuty:z.boolean().nullable(),
      driverLicense:z.string().trim().max(200).nullable(),badgeIssueDate:z.iso.date().nullable(),
      badgeValidUntil:z.iso.date().nullable(),
    }).optional(),
  }),
});
export type UpdateEmployeeProfileRequest=z.infer<typeof updateEmployeeProfileRequestSchema>;

export const integrationEmployeeFieldSchema=z.enum([
  'id','fullName','status','primaryPositionId','primaryPositionName','totalFte','secondaryCount',
  'birthDate','inn','passportSeries','passportNumber',
]);
export type IntegrationEmployeeField=z.infer<typeof integrationEmployeeFieldSchema>;
export const integrationEmployeeSchema=z.strictObject({
  id:z.uuid().optional(),fullName:z.string().optional(),status:employeeStatusSchema.optional(),
  primaryPositionId:z.string().nullable().optional(),primaryPositionName:z.string().nullable().optional(),
  totalFte:z.number().min(0).max(2).optional(),secondaryCount:z.number().int().nonnegative().optional(),
  birthDate:z.iso.date().nullable().optional(),inn:z.string().nullable().optional(),
  passportSeries:z.string().nullable().optional(),passportNumber:z.string().nullable().optional(),
});
export const integrationEmployeesPageSchema=z.strictObject({
  items:z.array(integrationEmployeeSchema),page:z.strictObject({
    limit:z.number().int().min(1).max(100),hasMore:z.boolean(),nextCursor:z.string().min(1).max(2048).nullable(),
  }),
});
export type IntegrationEmployee=z.infer<typeof integrationEmployeeSchema>;
export type IntegrationEmployeesPage=z.infer<typeof integrationEmployeesPageSchema>;

export const appointmentHistoryItemSchema = appointmentSchema.pick({
  id:true,kind:true,positionId:true,positionName:true,fte:true,effectiveFrom:true,effectiveTo:true,
});
export const appointmentHistorySchema = z.object({
  employeeId:z.uuid(),asOf:z.iso.date(),recordedAt:z.iso.datetime().nullable(),items:z.array(appointmentHistoryItemSchema),
  totalFte:z.number().min(0).max(2),primaryCount:z.number().int().nonnegative(),
  secondaryCount:z.number().int().nonnegative(),
});
export type AppointmentHistory = z.infer<typeof appointmentHistorySchema>;

export const contractTypeSchema = z.enum(['permanent','fixed_term']);
export const contractStatusSchema = z.enum(['draft','active','ended','terminated']);
export const laborContractSchema = z.object({
  id:z.uuid(),employeeId:z.uuid(),number:z.string(),type:contractTypeSchema,
  signedAt:z.iso.date(),effectiveFrom:z.iso.date(),effectiveTo:z.iso.date().nullable(),
  probationUntil:z.iso.date().nullable(),status:contractStatusSchema,
  basisDocumentId:z.uuid().nullable(),createdAt:z.iso.datetime(),
});
export const laborContractsSchema = z.object({items:z.array(laborContractSchema)});
export type LaborContract = z.infer<typeof laborContractSchema>;
export const createContractDraftRequestSchema = z.strictObject({
  number:z.string().trim().min(1).max(100),type:contractTypeSchema,signedAt:z.iso.date(),
  effectiveFrom:z.iso.date(),effectiveTo:z.iso.date().optional(),probationUntil:z.iso.date().optional(),
  basisDocumentId:z.uuid().optional(),basis:z.string().trim().min(3).max(2000),
}).superRefine((value,ctx)=>{
  if (value.type==='fixed_term' && !value.effectiveTo) ctx.addIssue({code:'custom',path:['effectiveTo'],message:'Для срочного договора укажите дату окончания'});
  if (value.type==='permanent' && value.effectiveTo) ctx.addIssue({code:'custom',path:['effectiveTo'],message:'Для бессрочного договора дата окончания не указывается'});
  if (value.effectiveTo && value.effectiveTo<value.effectiveFrom) ctx.addIssue({code:'custom',path:['effectiveTo'],message:'Дата окончания раньше начала договора'});
  if (value.probationUntil && (value.probationUntil<value.effectiveFrom || value.effectiveTo && value.probationUntil>value.effectiveTo))
    ctx.addIssue({code:'custom',path:['probationUntil'],message:'Испытательный срок вне периода договора'});
});
export type CreateContractDraftRequest = z.infer<typeof createContractDraftRequestSchema>;

export const employeeIdCardStatusSchema = z.enum(['draft','published','expired','revoked']);
export const employeeIdCardSchema = z.object({
  id:z.uuid(),employeeId:z.uuid(),employeeCode:z.string(),status:employeeIdCardStatusSchema,
  issueDate:z.iso.date(),validUntil:z.iso.date(),fullNameRu:z.string(),fullNameTg:z.string(),
  positionRu:z.string(),positionTg:z.string(),departmentRu:z.string(),departmentTg:z.string(),
  publicUrl:z.url().nullable(),publishedAt:z.iso.datetime().nullable(),revokedAt:z.iso.datetime().nullable(),
  revokeReason:z.string().nullable(),createdAt:z.iso.datetime(),
});
export const employeeIdCardsSchema=z.object({items:z.array(employeeIdCardSchema)});
export type EmployeeIdCard=z.infer<typeof employeeIdCardSchema>;
export const createEmployeeIdCardRequestSchema=z.strictObject({
  employeeCode:z.string().trim().min(1).max(50).regex(/^[A-Za-z0-9._-]+$/),
  issueDate:z.iso.date(),validUntil:z.iso.date(),fullNameTg:z.string().trim().min(1).max(240),
  positionTg:z.string().trim().min(1).max(240),departmentTg:z.string().trim().min(1).max(240),
}).refine((value)=>value.validUntil>=value.issueDate,{path:['validUntil'],message:'Срок действия раньше даты выдачи'});
export type CreateEmployeeIdCardRequest=z.infer<typeof createEmployeeIdCardRequestSchema>;
export const revokeEmployeeIdCardRequestSchema=z.strictObject({reason:z.string().trim().min(3).max(500)});
export const publicEmployeeIdCardSchema=z.object({
  valid:z.literal(true),fullName:z.string(),position:z.string(),department:z.string(),
  employeeCode:z.string(),validUntil:z.iso.date(),photoUrl:z.url().nullable(),
});
export type PublicEmployeeIdCard=z.infer<typeof publicEmployeeIdCardSchema>;
export const employeePhotoConsentSchema=z.object({
  employeeId:z.uuid(),active:z.boolean(),basis:z.string().nullable(),recordedAt:z.iso.datetime().nullable(),
  actorName:z.string().nullable(),evidenceDocumentId:z.uuid().nullable(),hasPublishablePhoto:z.boolean(),
});
export const recordEmployeePhotoConsentSchema=z.strictObject({
  decision:z.enum(['grant','revoke']),basis:z.string().trim().min(3).max(1000),
  evidenceDocumentId:z.uuid().optional(),
});
export type EmployeePhotoConsent=z.infer<typeof employeePhotoConsentSchema>;
export type RecordEmployeePhotoConsent=z.infer<typeof recordEmployeePhotoConsentSchema>;

export const credentialPrintJobStatusSchema=z.enum([
  'queued','claimed','rendering','pdf_ready','failed','cancelled','operator_confirmed','operator_rejected',
]);
export type CredentialPrintJobStatus=z.infer<typeof credentialPrintJobStatusSchema>;
export const createCredentialPrintJobRequestSchema=z.strictObject({
  cardId:z.uuid(),templateId:z.string().trim().min(1).max(128),copies:z.number().int().min(1).max(10),
  idempotencyKey:z.string().trim().min(8).max(128).regex(/^[A-Za-z0-9._-]+$/),
});
export type CreateCredentialPrintJobRequest=z.infer<typeof createCredentialPrintJobRequestSchema>;
export const confirmCredentialPrintJobRequestSchema=z.strictObject({
  printedCopies:z.number().int().min(1).max(10),printerName:z.string().trim().min(2).max(120),
  notes:z.string().trim().max(1000).optional(),
});
export type ConfirmCredentialPrintJobRequest=z.infer<typeof confirmCredentialPrintJobRequestSchema>;
export const rejectCredentialPrintJobRequestSchema=z.strictObject({reason:z.string().trim().min(3).max(1000)});
export type RejectCredentialPrintJobRequest=z.infer<typeof rejectCredentialPrintJobRequestSchema>;
export const credentialPrintJobSchema=z.object({
  id:z.uuid(),cardId:z.uuid(),employeeId:z.uuid(),templateId:z.string(),templateSha256:z.string().regex(/^[0-9a-f]{64}$/),
  employeeFullName:z.string().min(1),
  copies:z.number().int().positive(),status:credentialPrintJobStatusSchema,agentId:z.string().nullable(),
  pdfSha256:z.string().regex(/^[0-9a-f]{64}$/).nullable(),pdfBytes:z.number().int().positive().nullable(),
  errorCode:z.string().nullable(),createdAt:z.iso.datetime(),claimedAt:z.iso.datetime().nullable(),
  completedAt:z.iso.datetime().nullable(),pdfExpiresAt:z.iso.datetime().nullable(),
  printedCopies:z.number().int().positive().nullable(),printerName:z.string().nullable(),operatorNotes:z.string().nullable(),
  confirmedByDisplayName:z.string().nullable(),confirmedAt:z.iso.datetime().nullable(),
});
export type CredentialPrintJob=z.infer<typeof credentialPrintJobSchema>;
export const credentialPrintJobsSchema=z.object({items:z.array(credentialPrintJobSchema)});
export const credentialPrintResultMetadataSchema=z.strictObject({
  job_id:z.uuid(),status:z.enum(['pdf_ready','failed']),agent_version:z.string().min(1).max(50),
  completed_at:z.iso.datetime(),pdf_sha256:z.string().regex(/^[0-9a-f]{64}$/).optional(),
  pdf_bytes:z.number().int().positive().max(10_485_760).optional(),detail:z.string().max(500).optional(),
});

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
export const endSecondaryDraftRequestSchema = z.strictObject({
  effectiveDate: z.iso.date(), basis: z.string().trim().min(3).max(2000),
});
export type EndSecondaryDraftRequest = z.infer<typeof endSecondaryDraftRequestSchema>;
export const transferPrimaryDraftRequestSchema = z.strictObject({
  positionId: z.string().min(1), fte: z.number().positive().max(1),
  effectiveDate: z.iso.date(), basis: z.string().trim().min(3).max(2000),
});
export type TransferPrimaryDraftRequest = z.infer<typeof transferPrimaryDraftRequestSchema>;
export const assignPrimaryDraftRequestSchema = transferPrimaryDraftRequestSchema;
export type AssignPrimaryDraftRequest = z.infer<typeof assignPrimaryDraftRequestSchema>;
export const terminateEmployeeDraftRequestSchema = z.strictObject({
  effectiveDate: z.iso.date(), basis: z.string().trim().min(3).max(2000),
});
export type TerminateEmployeeDraftRequest = z.infer<typeof terminateEmployeeDraftRequestSchema>;

export const reauthRequestSchema = z.strictObject({ password: z.string().min(1).max(1024) });
export const reauthResponseSchema = z.object({ reauthenticatedUntil: z.iso.datetime() });

export const accessCategorySchema = z.enum(['work', 'personal', 'sensitive']);
export const accessSubjectSchema = z.enum(['role', 'user']);
export const accessEffectSchema = z.enum(['allow', 'deny']);
export const accessScopeSchema = z.enum(['company', 'unit']);
export const accessUserSchema = z.object({ id: z.uuid(), email: z.email(), displayName: z.string(), role: userRoleSchema });
export const accessUsersSchema = z.object({ items: z.array(accessUserSchema) });

export const managedUserSchema = z.object({
  id: z.uuid(), email: z.email(), displayName: z.string().min(1), role: userRoleSchema,
  active: z.boolean(), totpEnabled: z.boolean(), employeeId: z.uuid().nullable(),
  employeeName: z.string().nullable(), createdAt: z.iso.datetime(),
});
export type ManagedUser = z.infer<typeof managedUserSchema>;
export const managedUsersSchema = z.object({ items: z.array(managedUserSchema) });
export const managedUserMutationSchema = managedUserSchema.extend({ setupUri: z.string().url().nullable() });
export const createManagedUserSchema = z.strictObject({
  email: z.email().max(254), displayName: z.string().trim().min(1).max(200), role: userRoleSchema,
  employeeId: z.uuid().nullable().optional(), password: z.string().min(12).max(1024),
  passwordConfirmation: z.string().min(12).max(1024), totpEnabled: z.boolean(),
}).superRefine((value, context) => {
  if (value.password !== value.passwordConfirmation) context.addIssue({ code: 'custom', path: ['passwordConfirmation'], message: 'Пароли не совпадают' });
});
export type CreateManagedUser = z.infer<typeof createManagedUserSchema>;
export const updateManagedUserSchema = z.strictObject({
  email: z.email().max(254).optional(), displayName: z.string().trim().min(1).max(200).optional(),
  role: userRoleSchema.optional(), employeeId: z.uuid().nullable().optional(), active: z.boolean().optional(),
  totpEnabled: z.boolean().optional(),
});
export type UpdateManagedUser = z.infer<typeof updateManagedUserSchema>;
export const resetManagedUserPasswordSchema = z.strictObject({
  password: z.string().min(12).max(1024), passwordConfirmation: z.string().min(12).max(1024),
}).superRefine((value, context) => {
  if (value.password !== value.passwordConfirmation) context.addIssue({ code: 'custom', path: ['passwordConfirmation'], message: 'Пароли не совпадают' });
});
export type ResetManagedUserPassword = z.infer<typeof resetManagedUserPasswordSchema>;
export const accessPolicySchema = z.object({
  id: z.uuid(), subjectType: accessSubjectSchema, subjectId: z.string(), category: accessCategorySchema,
  effect: accessEffectSchema, scope: accessScopeSchema, unitId: z.string().nullable(),
});
export const accessPoliciesSchema = z.object({ items: z.array(accessPolicySchema) });
export const putAccessPolicySchema = z.strictObject({
  subjectType: accessSubjectSchema, subjectId: z.string().min(1), category: accessCategorySchema,
  effect: accessEffectSchema, scope: accessScopeSchema, unitId: z.string().optional(),
  reason: z.string().trim().min(3).max(500),
});
export const deleteAccessPolicySchema = z.strictObject({ reason: z.string().trim().min(3).max(500) });
export const managerMappingSchema = z.object({ nodeId: z.string(), userId: z.uuid(), displayName: z.string() });
export const managerMappingsSchema = z.object({ items: z.array(managerMappingSchema) });
export type AccessPolicy = z.infer<typeof accessPolicySchema>;

export const actionCapabilitySchema=z.enum([
  'employee_export.create','employee_export.list_own','employee_export.list_all',
  'employee_export.download_own','employee_export.download_all',
  'employee_profile.update','employee_documents.manage',
]);
export type ActionCapability=z.infer<typeof actionCapabilitySchema>;
export const actionPermissionSchema=z.object({
  id:z.uuid(),subjectType:accessSubjectSchema,subjectId:z.string(),capability:actionCapabilitySchema,effect:accessEffectSchema,
});
export type ActionPermission=z.infer<typeof actionPermissionSchema>;
export const actionPermissionsSchema=z.object({items:z.array(actionPermissionSchema)});
export const putActionPermissionSchema=z.strictObject({
  subjectType:accessSubjectSchema,subjectId:z.string().min(1),capability:actionCapabilitySchema,effect:accessEffectSchema,
  reason:z.string().trim().min(3).max(500),
});
export const employeeExportCapabilitiesSchema=z.object({
  create:z.boolean(),listOwn:z.boolean(),listAll:z.boolean(),downloadOwn:z.boolean(),downloadAll:z.boolean(),
});
export type EmployeeExportCapabilities=z.infer<typeof employeeExportCapabilitiesSchema>;

export const draftStatusSchema = z.enum(['draft', 'pending_approval', 'approved', 'applied', 'rejected']);
export const managerApprovalSchema = z.object({ userId: z.uuid(), displayName: z.string(),
  status: z.enum(['pending', 'approved', 'rejected']), reason: z.string().nullable() });
export const personnelDraftSummarySchema = z.object({
  id: z.uuid(), employeeId: z.uuid(), employeeFullName: z.string(),
  changeType: z.enum(['hire','assign_primary','end_secondary','transfer_primary','terminate_employee','contract_create']), status: draftStatusSchema,
  effectiveDate: z.iso.date(), targetAppointmentId: z.uuid().nullable(),
  basis: z.string(), createdAt: z.iso.datetime(), managerApprovals: z.array(managerApprovalSchema),
  readyForDirector: z.boolean(), orderNumber: z.string().nullable(), orderDate: z.iso.date().nullable(),
  rejectionReason: z.string().nullable(),
});
export const personnelDraftDetailSchema = personnelDraftSummarySchema.extend({ assignments: z.array(appointmentSchema) });
export const personnelDraftsSchema = z.object({ items: z.array(personnelDraftSummarySchema) });
export const personnelDecisionSchema = z.strictObject({
  decision: z.enum(['approve', 'reject']), reason: z.string().trim().max(1000).optional(),
  orderNumber: z.string().trim().max(100).optional(), orderDate: z.iso.date().optional(),
});
export type PersonnelDraftSummary = z.infer<typeof personnelDraftSummarySchema>;
export type PersonnelDraftDetail = z.infer<typeof personnelDraftDetailSchema>;

export const employeeDocumentSchema = z.object({
  id: z.uuid(), employeeId: z.uuid(), documentType: z.enum(['contract','order','identity','photo','other']),
  originalName: z.string(), mimeType: z.string(), byteSize: z.number().int().positive(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/), status: z.enum(['pending','clean','infected','error','archived']),
  version: z.number().int().positive(), expiresOn: z.iso.date().nullable(), createdAt: z.iso.datetime(),
  scanAttempts: z.number().int().min(0).max(3), nextScanAt: z.iso.datetime().nullable(),
});
export const employeeDocumentsSchema = z.object({ items: z.array(employeeDocumentSchema) });
export type EmployeeDocument = z.infer<typeof employeeDocumentSchema>;
export const documentScanAlertsSchema = z.object({items:z.array(z.object({
  documentId:z.uuid(),employeeId:z.uuid(),employeeFullName:z.string(),originalName:z.string(),
  scanAttempts:z.number().int().min(3),createdAt:z.iso.datetime(),
}))});

export const notificationTypeSchema=z.enum(['document_expiring','contract_expiring','probation_expiring']);
export const notificationSchema=z.object({
  id:z.uuid(),type:notificationTypeSchema,title:z.string().min(1),body:z.string().min(1),
  href:z.string().regex(/^\/employees\/[0-9a-f-]{36}$/),employeeId:z.uuid(),
  thresholdDays:z.union([z.literal(3),z.literal(7),z.literal(14),z.literal(30),z.literal(90)]),
  dueOn:z.iso.date(),readAt:z.iso.datetime().nullable(),createdAt:z.iso.datetime(),
});
export type Notification=z.infer<typeof notificationSchema>;
export const notificationsSchema=z.object({items:z.array(notificationSchema)});
export const notificationUnreadCountSchema=z.object({count:z.number().int().nonnegative()});

export const dashboardActionKindSchema=z.enum([
  'approval','document_expiring','contract_expiring','probation_expiring',
]);
export const dashboardActionItemSchema=z.object({
  id:z.string().min(1),kind:dashboardActionKindSchema,title:z.string().min(1),detail:z.string().min(1),
  href:z.string().regex(/^\/(approvals|employees)\/[0-9a-f-]{36}$/),dueOn:z.iso.date().nullable(),
  urgency:z.enum(['normal','attention','critical']),
});
export const dashboardSummarySchema=z.object({
  generatedAt:z.iso.datetime(),scope:z.enum(['company','managed_branch']),
  metrics:z.object({
    headcount:z.number().int().nonnegative(),totalFte:z.number().nonnegative(),
    activeSecondaryAppointments:z.number().int().nonnegative(),pendingApprovals:z.number().int().nonnegative(),
    expiringDocuments:z.number().int().nonnegative(),expiringContracts:z.number().int().nonnegative(),
    probationEnding:z.number().int().nonnegative(),vacantFte:z.number().nonnegative(),openTasks:z.number().int().nonnegative(),
  }),
  actionItems:z.array(dashboardActionItemSchema),
});
export type DashboardSummary=z.infer<typeof dashboardSummarySchema>;
export type DashboardActionItem=z.infer<typeof dashboardActionItemSchema>;

export const staffingSlotStatusSchema=z.enum(['active','frozen','closed']);
export const staffingSlotSchema=z.object({
  id:z.uuid(),code:z.string().min(1),positionId:z.string().min(1),positionName:z.string().min(1),
  plannedFte:z.number().positive().max(1),occupiedFte:z.number().nonnegative(),vacantFte:z.number().nonnegative(),
  effectiveFrom:z.iso.date(),effectiveTo:z.iso.date().nullable(),status:staffingSlotStatusSchema,isCurrent:z.boolean(),
  isHead:z.boolean(),notes:z.string().nullable(),createdAt:z.iso.datetime(),
});
export const staffingSummarySchema=z.object({items:z.array(staffingSlotSchema),totals:z.object({
  plannedFte:z.number().nonnegative(),occupiedFte:z.number().nonnegative(),vacantFte:z.number().nonnegative(),
  overstaffedFte:z.number().nonnegative(),
})});
export const createStaffingSlotSchema=z.strictObject({
  code:z.string().trim().min(2).max(50).regex(/^[A-Za-z0-9._-]+$/),positionId:z.string().min(1),
  plannedFte:z.number().positive().max(1),isHead:z.boolean().default(false),effectiveFrom:z.iso.date(),notes:z.string().trim().max(1000).optional(),
  reason:z.string().trim().min(3).max(1000),
});
export type StaffingSlot=z.infer<typeof staffingSlotSchema>;
export type StaffingSummary=z.infer<typeof staffingSummarySchema>;
export type CreateStaffingSlot=z.infer<typeof createStaffingSlotSchema>;

export const staffingChangeActionSchema=z.enum(['create','update','close']);
export const staffingChangeStatusSchema=z.enum(['pending_approval','approved','applied','rejected','conflicted']);
export const staffingChangeRequestSchema=z.object({
  id:z.uuid(),action:staffingChangeActionSchema,targetSlotId:z.uuid().nullable(),status:staffingChangeStatusSchema,
  code:z.string(),positionId:z.string(),positionName:z.string(),plannedFte:z.number().positive().max(1),
  isHead:z.boolean(),effectiveDate:z.iso.date(),notes:z.string().nullable(),basis:z.string(),createdByName:z.string(),
  createdAt:z.iso.datetime(),decidedByName:z.string().nullable(),decidedAt:z.iso.datetime().nullable(),
  rejectionReason:z.string().nullable(),conflictReason:z.string().nullable(),
  orderNumber:z.string().nullable(),orderDate:z.iso.date().nullable(),
});
export const staffingChangeRequestsSchema=z.object({items:z.array(staffingChangeRequestSchema)});
export const createStaffingChangeRequestSchema=z.strictObject({
  action:staffingChangeActionSchema,targetSlotId:z.uuid().optional(),code:z.string().trim().min(2).max(50)
    .regex(/^[A-Za-z0-9._-]+$/).optional(),positionId:z.string().min(1).optional(),
  plannedFte:z.number().positive().max(1).optional(),isHead:z.boolean().default(false),effectiveDate:z.iso.date(),
  notes:z.string().trim().max(1000).optional(),basis:z.string().trim().min(3).max(2000),
  idempotencyKey:z.string().trim().min(8).max(128).regex(/^[A-Za-z0-9._-]+$/),
}).superRefine((value,ctx)=>{
  if(value.action==='create'&&(!value.code||!value.positionId||value.plannedFte===undefined))
    ctx.addIssue({code:'custom',message:'Для новой единицы укажите код, должность и ставку'});
  if(value.action!=='create'&&!value.targetSlotId)
    ctx.addIssue({code:'custom',path:['targetSlotId'],message:'Выберите штатную единицу'});
  if(value.action==='update'&&(value.plannedFte===undefined||!value.positionId))
    ctx.addIssue({code:'custom',message:'Для изменения укажите должность и ставку'});
});
export const staffingChangeDecisionSchema=z.strictObject({
  decision:z.enum(['approve','reject']),reason:z.string().trim().max(1000).optional(),
  orderNumber:z.string().trim().max(100).optional(),orderDate:z.iso.date().optional(),
}).superRefine((value,ctx)=>{
  if(value.decision==='approve'&&(!value.orderNumber||!value.orderDate))
    ctx.addIssue({code:'custom',message:'Для утверждения укажите номер и дату приказа'});
  if(value.decision==='reject'&&(!value.reason||value.reason.length<3))
    ctx.addIssue({code:'custom',path:['reason'],message:'Для отклонения укажите причину'});
});
export type StaffingChangeRequest=z.infer<typeof staffingChangeRequestSchema>;
export type CreateStaffingChangeRequest=z.infer<typeof createStaffingChangeRequestSchema>;
export type StaffingChangeDecision=z.infer<typeof staffingChangeDecisionSchema>;

export const employeeExportStatusSchema=z.enum(['queued','processing','ready','failed','expired']);
export const employeeExportFilterSchema=z.enum(['all','candidate','active','on_leave','suspended','terminated']);
export const createEmployeeExportSchema=z.strictObject({
  employeeStatus:employeeExportFilterSchema.default('all'),
  idempotencyKey:z.string().trim().min(8).max(128).regex(/^[A-Za-z0-9._-]+$/),
});
export const employeeExportJobSchema=z.object({
  id:z.uuid(),status:employeeExportStatusSchema,employeeStatus:employeeExportFilterSchema,
  createdByName:z.string().min(1),createdAt:z.iso.datetime(),startedAt:z.iso.datetime().nullable(),
  completedAt:z.iso.datetime().nullable(),expiresAt:z.iso.datetime().nullable(),rowCount:z.number().int().nonnegative(),
  byteSize:z.number().int().nonnegative(),errorMessage:z.string().nullable(),canDownload:z.boolean(),
});
export const employeeExportJobsSchema=z.object({items:z.array(employeeExportJobSchema)});
export type EmployeeExportStatus=z.infer<typeof employeeExportStatusSchema>;
export type CreateEmployeeExport=z.infer<typeof createEmployeeExportSchema>;
export type EmployeeExportJob=z.infer<typeof employeeExportJobSchema>;

export const employeeExportQueueName='ttl-hr-background';
export const employeeExportQueueJobName='employee-export';
export const employeeExportQueuePayloadSchema=z.strictObject({jobId:z.uuid()});
export type EmployeeExportQueuePayload=z.infer<typeof employeeExportQueuePayloadSchema>;

export const operationalIncidentSourceSchema=z.enum(['personnel_application','outbox_publish','employee_export','audit_anchor']);
export const operationalIncidentSchema=z.object({
  id:z.string().regex(/^\d+$/),sourceType:operationalIncidentSourceSchema,sourceId:z.string().nullable(),
  status:z.enum(['open','resolved']),severity:z.enum(['error','critical']),title:z.string().min(1),summary:z.string().min(1),
  errorCode:z.string().min(1),attemptCount:z.number().int().positive(),retryMode:z.enum(['automatic','manual']),
  nextRetryAt:z.iso.datetime().nullable(),firstOccurredAt:z.iso.datetime(),lastOccurredAt:z.iso.datetime(),
  resolvedAt:z.iso.datetime().nullable(),canRetry:z.boolean(),
});
export const operationalIncidentsSchema=z.object({
  summary:z.object({open:z.number().int().nonnegative(),critical:z.number().int().nonnegative(),automaticRetry:z.number().int().nonnegative()}),
  items:z.array(operationalIncidentSchema),
});
export type OperationalIncident=z.infer<typeof operationalIncidentSchema>;
export type OperationalIncidents=z.infer<typeof operationalIncidentsSchema>;

export const breakGlassScopeSchema=z.enum(['vps_shell','database_readonly','container_diagnostics','key_recovery']);
export const breakGlassStatusSchema=z.enum(['pending','approved','active','denied','expired','closed']);
export const createBreakGlassRequestSchema=z.strictObject({
  scope:breakGlassScopeSchema,target:z.string().trim().min(3).max(160),reason:z.string().trim().min(20).max(2000),
  ticketReference:z.string().trim().min(3).max(80).regex(/^[A-Za-z0-9][A-Za-z0-9._/-]{2,79}$/),
  requestedMinutes:z.union([z.literal(15),z.literal(30),z.literal(45),z.literal(60)]),
});
export const breakGlassDecisionSchema=z.strictObject({
  decision:z.enum(['approve','deny']),approvedMinutes:z.union([z.literal(15),z.literal(30),z.literal(45),z.literal(60)]).optional(),
  reason:z.string().trim().min(10).max(1000),
}).superRefine((value,ctx)=>{if(value.decision==='approve'&&value.approvedMinutes===undefined)
  ctx.addIssue({code:'custom',path:['approvedMinutes'],message:'Укажите срок аварийного окна'});});
export const activateBreakGlassRequestSchema=z.strictObject({
  emergencyAccountReference:z.string().trim().min(3).max(120).regex(/^[A-Za-z0-9][A-Za-z0-9._:@/-]{2,119}$/),
});
export const closeBreakGlassRequestSchema=z.strictObject({summary:z.string().trim().min(10).max(1000)});
export const breakGlassRequestSchema=z.object({
  id:z.uuid(),scope:breakGlassScopeSchema,target:z.string(),reason:z.string(),ticketReference:z.string(),
  requestedMinutes:z.number().int(),status:breakGlassStatusSchema,requestedById:z.uuid(),requestedByName:z.string(),
  createdAt:z.iso.datetime(),decidedByName:z.string().nullable(),decidedAt:z.iso.datetime().nullable(),
  decisionReason:z.string().nullable(),approvedMinutes:z.number().int().nullable(),approvedUntil:z.iso.datetime().nullable(),
  activatedByName:z.string().nullable(),activatedAt:z.iso.datetime().nullable(),emergencyAccountReference:z.string().nullable(),
  closedByName:z.string().nullable(),closedAt:z.iso.datetime().nullable(),closureSummary:z.string().nullable(),
  canDecide:z.boolean(),canActivate:z.boolean(),canClose:z.boolean(),
});
export const breakGlassRequestsSchema=z.object({items:z.array(breakGlassRequestSchema),serverTime:z.iso.datetime()});
export type BreakGlassScope=z.infer<typeof breakGlassScopeSchema>;
export type BreakGlassRequest=z.infer<typeof breakGlassRequestSchema>;
export type BreakGlassRequests=z.infer<typeof breakGlassRequestsSchema>;
export type CreateBreakGlassRequest=z.infer<typeof createBreakGlassRequestSchema>;
export type BreakGlassDecision=z.infer<typeof breakGlassDecisionSchema>;

export const legacyImportRunStatusSchema=z.enum([
  'dry_run','pending_approval','approved','rejected','applying','applied','failed','rolled_back',
]);
export const legacyImportReportSummarySchema=z.strictObject({
  reportVersion:z.literal('ttl-legacy-import-report-v1'),generatedAt:z.iso.datetime(),
  sourceSystem:z.string().regex(/^[a-z0-9][a-z0-9._-]+$/),inputSha256:z.string().regex(/^[a-f0-9]{64}$/),
  mappingSha256:z.string().regex(/^[a-f0-9]{64}$/),reportSha256:z.string().regex(/^[a-f0-9]{64}$/),
  totalRecords:z.number().int().nonnegative(),validRecords:z.number().int().nonnegative(),
  applicableRecords:z.number().int().nonnegative(),mappedRecords:z.number().int().nonnegative(),
  blockedRecords:z.literal(0),alreadyImportedRecords:z.number().int().nonnegative(),warnings:z.number().int().nonnegative(),
  targetCheck:z.literal('completed'),result:z.literal('ready_for_review'),
  issueCounts:z.record(z.string().regex(/^[A-Z0-9_]+$/),z.number().int().nonnegative()),
}).superRefine((value,context)=>{
  if(value.validRecords!==value.totalRecords)context.addIssue({code:'custom',path:['validRecords'],message:'Все записи должны пройти проверку'});
  if(value.applicableRecords+value.alreadyImportedRecords!==value.totalRecords)
    context.addIssue({code:'custom',path:['applicableRecords'],message:'Количество записей не сходится'});
  if(value.mappedRecords!==value.totalRecords)context.addIssue({code:'custom',path:['mappedRecords'],message:'Не все должности сопоставлены'});
  const warningCount=Object.values(value.issueCounts).reduce((sum,count)=>sum+count,0);
  if(value.warnings!==warningCount)context.addIssue({code:'custom',path:['warnings'],message:'Количество предупреждений не сходится'});
  if(value.alreadyImportedRecords!==(value.issueCounts.SOURCE_ALREADY_IMPORTED??0))
    context.addIssue({code:'custom',path:['alreadyImportedRecords'],message:'Количество ранее импортированных записей не сходится'});
});
export const legacyImportIssueSchema=z.strictObject({
  recordRef:z.string().regex(/^[a-f0-9]{16}$/).nullable(),severity:z.enum(['error','warning']),
  code:z.string().regex(/^[A-Z0-9_]+$/),path:z.string().min(1).max(500),message:z.string().min(1).max(1000),
});
export const legacyImportReportFileSchema=legacyImportReportSummarySchema.safeExtend({
  issues:z.array(legacyImportIssueSchema).max(200_000),
});
export const createLegacyImportRunSchema=legacyImportReportSummarySchema;
export const legacyImportDecisionSchema=z.strictObject({
  decision:z.enum(['approve','reject']),reason:z.string().trim().min(3).max(1000).optional(),
  orderNumber:z.string().trim().min(1).max(100).optional(),orderDate:z.iso.date().optional(),
}).superRefine((value,context)=>{
  if(value.decision==='approve'&&(!value.orderNumber||!value.orderDate))
    context.addIssue({code:'custom',path:['orderNumber'],message:'Для утверждения нужны номер и дата приказа'});
  if(value.decision==='reject'&&!value.reason)
    context.addIssue({code:'custom',path:['reason'],message:'Для отклонения укажите причину'});
});
export const legacyImportRunSchema=z.object({
  id:z.uuid(),status:legacyImportRunStatusSchema,report:legacyImportReportSummarySchema,
  createdById:z.uuid(),createdByName:z.string().min(1),createdAt:z.iso.datetime(),
  decidedByName:z.string().nullable(),decidedAt:z.iso.datetime().nullable(),rejectionReason:z.string().nullable(),
  orderNumber:z.string().nullable(),orderDate:z.iso.date().nullable(),appliedAt:z.iso.datetime().nullable(),
  failureReason:z.string().nullable(),failedAt:z.iso.datetime().nullable(),restorePointReference:z.string().nullable(),
  canDecide:z.boolean(),
});
export const legacyImportRunsSchema=z.object({items:z.array(legacyImportRunSchema)});
export type LegacyImportReportSummary=z.infer<typeof legacyImportReportSummarySchema>;
export type LegacyImportReportFile=z.infer<typeof legacyImportReportFileSchema>;
export type CreateLegacyImportRun=z.infer<typeof createLegacyImportRunSchema>;
export type LegacyImportDecision=z.infer<typeof legacyImportDecisionSchema>;
export type LegacyImportRun=z.infer<typeof legacyImportRunSchema>;
export const hrReferenceCategorySchema=z.enum(['department','position','city','office','marital_status','driver_license_category']);
export type HrReferenceCategory=z.infer<typeof hrReferenceCategorySchema>;
export const hrReferenceEntrySchema=z.object({
  id:z.uuid(),category:hrReferenceCategorySchema,code:z.string(),nameRu:z.string(),nameTg:z.string().nullable(),nameEn:z.string().nullable(),
  sourceNodeId:z.string().nullable(),parentName:z.string().nullable().default(null),sortOrder:z.number().int(),isActive:z.boolean(),canRestore:z.boolean().default(false),usageCount:z.number().int().nonnegative(),createdAt:z.iso.datetime(),updatedAt:z.iso.datetime(),
});
export type HrReferenceEntry=z.infer<typeof hrReferenceEntrySchema>;
export const hrReferenceCatalogSchema=z.object({category:hrReferenceCategorySchema,items:z.array(hrReferenceEntrySchema),total:z.number().int().nonnegative()});
export const hrReferenceUpsertSchema=z.strictObject({category:hrReferenceCategorySchema,code:z.string().trim().min(1).max(120),nameRu:z.string().trim().min(1).max(240),nameTg:z.string().trim().max(240).nullable().optional(),nameEn:z.string().trim().max(240).nullable().optional(),sortOrder:z.number().int().min(0).max(100000).optional()});
export type HrReferenceUpsert=z.infer<typeof hrReferenceUpsertSchema>;
export const hrOrganizationProfileSchema=z.object({
  id:z.literal(1),legalNameRu:z.string(),legalNameTg:z.string(),legalNameEn:z.string(),shortName:z.string(),legalForm:z.string().nullable(),taxId:z.string().nullable(),registrationNo:z.string().nullable(),
  addressRu:z.string().nullable(),addressTg:z.string().nullable(),addressEn:z.string().nullable(),phone:z.string().nullable(),email:z.string().nullable(),website:z.string().nullable(),logoUrl:z.string().nullable(),logoAlt:z.string().nullable(),updatedAt:z.iso.datetime(),
});
export type HrOrganizationProfile=z.infer<typeof hrOrganizationProfileSchema>;
export { approvedStructure } from './approved-structure';
export { findInitialPositionMapping,initialPositionCatalog } from './initial-position-catalog';
export type { InitialPositionCatalogEntry } from './initial-position-catalog';
