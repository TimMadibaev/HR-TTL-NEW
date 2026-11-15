import { Module } from '@nestjs/common';
import { AuthController } from './auth/auth.controller';
import { AuthService } from './auth/auth.service';
import { SessionGuard } from './auth/session.guard';
import { DatabaseService } from './database.service';
import { HealthController } from './health.controller';
import { OrganizationController } from './organization/organization.controller';
import { PeopleController } from './people/people.controller';
import { PeopleService } from './people/people.service';
import { AccessController } from './access/access.controller';
import { AccessService } from './access/access.service';
import { ApprovalController } from './approvals/approval.controller';
import { ApprovalService } from './approvals/approval.service';
import { DocumentAlertsController, DocumentsController } from './documents/documents.controller';
import { DocumentsService } from './documents/documents.service';

@Module({
  controllers: [AuthController, HealthController, OrganizationController, PeopleController, AccessController, ApprovalController, DocumentsController, DocumentAlertsController],
  providers: [DatabaseService, AuthService, SessionGuard, PeopleService, AccessService, ApprovalService, DocumentsService],
})
export class AppModule {}
