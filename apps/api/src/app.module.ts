import { Module } from '@nestjs/common';
import { AuthController } from './auth/auth.controller';
import { AuthService } from './auth/auth.service';
import { SessionGuard } from './auth/session.guard';
import { DatabaseService } from './database.service';
import { HealthController } from './health.controller';
import { OrganizationController } from './organization/organization.controller';

@Module({
  controllers: [AuthController, HealthController, OrganizationController],
  providers: [DatabaseService, AuthService, SessionGuard],
})
export class AppModule {}
