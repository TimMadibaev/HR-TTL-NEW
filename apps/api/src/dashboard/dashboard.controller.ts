import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { dashboardSummarySchema, type DashboardSummary } from '@ttl-hr/contracts';
import type { AuthenticatedRequest } from '../auth/session.guard';
import { SessionGuard } from '../auth/session.guard';
import { assertCoreModulesEnabled } from '../release-gates';
import { DashboardService } from './dashboard.service';

@Controller('dashboard')
@UseGuards(SessionGuard)
export class DashboardController {
  constructor(private readonly dashboard:DashboardService) {}

  @Get()
  async summary(@Req() req:AuthenticatedRequest):Promise<DashboardSummary> {
    assertCoreModulesEnabled();
    return dashboardSummarySchema.parse(await this.dashboard.summary(req.auth.user));
  }
}
