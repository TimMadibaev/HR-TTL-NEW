import { Module } from '@nestjs/common';
import { AuthController } from './auth/auth.controller';
import { AuthService } from './auth/auth.service';
import { SessionGuard } from './auth/session.guard';
import { DatabaseService } from './database.service';
import { HealthController } from './health.controller';
import { OrganizationController } from './organization/organization.controller';
import { PeopleController } from './people/people.controller';
import { PeopleService } from './people/people.service';

@Module({
  controllers: [AuthController, HealthController, OrganizationController, PeopleController],
  providers: [DatabaseService, AuthService, SessionGuard, PeopleService],
})
export class AppModule {}
