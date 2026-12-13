import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuthController } from './auth/auth.controller';
import { AuthService } from './auth/auth.service';
import { SessionGuard } from './auth/session.guard';
import { DatabaseService } from './database.service';
import { HealthController } from './health.controller';
import { OrganizationController } from './organization/organization.controller';
import { OrganizationService } from './organization/organization.service';
import { PeopleController } from './people/people.controller';
import { PeopleService } from './people/people.service';
import { AccessController } from './access/access.controller';
import { AccessService } from './access/access.service';
import { ApprovalController } from './approvals/approval.controller';
import { ApprovalService } from './approvals/approval.service';
import { DocumentAlertsController, DocumentsController } from './documents/documents.controller';
import { DocumentsService } from './documents/documents.service';
import { ContractsController } from './contracts/contracts.controller';
import { ContractsService } from './contracts/contracts.service';
import { CredentialsController, PublicCredentialsController } from './credentials/credentials.controller';
import { CredentialsService } from './credentials/credentials.service';
import { PrintArtifactCleanupService } from './credentials/print-artifact-cleanup.service';
import { PrintAgentController } from './print-agent/print-agent.controller';
import { PrintAgentGuard } from './print-agent/print-agent.guard';
import { PrintAgentService } from './print-agent/print-agent.service';
import { NotificationsController } from './notifications/notifications.controller';
import { NotificationsService } from './notifications/notifications.service';
import { DashboardController } from './dashboard/dashboard.controller';
import { DashboardService } from './dashboard/dashboard.service';
import { StaffingController } from './staffing/staffing.controller';
import { StaffingService } from './staffing/staffing.service';
import { ReportingController } from './reporting/reporting.controller';
import { ReportingService } from './reporting/reporting.service';
import { ApiRateLimitGuard } from './security/api-rate-limit.guard';
import { OperationsController } from './operations/operations.controller';
import { OperationsService } from './operations/operations.service';
import { IntegrationsController } from './integrations/integrations.controller';
import { IntegrationGuard } from './integrations/integration.guard';
import { IntegrationsService } from './integrations/integrations.service';
import { BreakGlassController } from './break-glass/break-glass.controller';
import { BreakGlassService } from './break-glass/break-glass.service';
import { LegacyImportController } from './import/legacy-import.controller';
import { LegacyImportService } from './import/legacy-import.service';
import { LegacyProfileUploadController } from './import/legacy-profile-upload.controller';
import { LegacyIncompleteUploadController } from './import/legacy-incomplete-upload.controller';
import { LegacyPhotoUploadController } from './import/legacy-photo-upload.controller';
import { UserManagementController } from './user-management/user-management.controller';
import { UserManagementService } from './user-management/user-management.service';
import { HrReferencesController } from './hr-references/hr-references.controller';
import { HrReferencesService } from './hr-references/hr-references.service';
import { OrganizationBrandController } from './hr-references/organization-brand.controller';
import { AdminApprovalPolicyController } from './admin-approval-policy/admin-approval-policy.controller';
import { AdminApprovalPolicyService } from './admin-approval-policy/admin-approval-policy.service';

@Module({
  controllers: [AuthController, HealthController, OrganizationController, PeopleController, AccessController, ApprovalController,
    DocumentsController, DocumentAlertsController, ContractsController, CredentialsController, PublicCredentialsController,
    PrintAgentController, NotificationsController, DashboardController, StaffingController, ReportingController,OperationsController,
    IntegrationsController,BreakGlassController,LegacyImportController,LegacyProfileUploadController,LegacyIncompleteUploadController,
    LegacyPhotoUploadController,UserManagementController,HrReferencesController,OrganizationBrandController,AdminApprovalPolicyController],
  providers: [DatabaseService, AuthService, SessionGuard, OrganizationService,PeopleService, AccessService, ApprovalService, DocumentsService,
    ContractsService, CredentialsService, PrintArtifactCleanupService, PrintAgentGuard, PrintAgentService, NotificationsService,
    DashboardService, StaffingService, ReportingService,OperationsService,IntegrationGuard,IntegrationsService,BreakGlassService,
    LegacyImportService,UserManagementService,HrReferencesService,AdminApprovalPolicyService,
    {provide:APP_GUARD,useClass:ApiRateLimitGuard}],
})
export class AppModule {}
