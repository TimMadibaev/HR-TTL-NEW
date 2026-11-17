import { Controller, Get, Req, ServiceUnavailableException, UseGuards } from '@nestjs/common';
import { dashboardSummarySchema, type DashboardSummary } from '@ttl-hr/contracts';
import type { AuthenticatedRequest } from '../auth/session.guard';
import { SessionGuard } from '../auth/session.guard';
import { getConfig } from '../config';
import { DashboardService } from './dashboard.service';

@Controller('dashboard')
@UseGuards(SessionGuard)
export class DashboardController {
  constructor(private readonly dashboard:DashboardService) {}

  @Get()
  async summary(@Req() req:AuthenticatedRequest):Promise<DashboardSummary> {
    if(getConfig().appEnv!=='local')throw new ServiceUnavailableException('Дашборд пока доступен только локально');
    return dashboardSummarySchema.parse(await this.dashboard.summary(req.auth.user));
  }
}
