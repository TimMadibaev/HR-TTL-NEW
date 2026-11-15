import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, Param, Post, Query, Req, ServiceUnavailableException, UseGuards } from '@nestjs/common';
import { employeeDetailSchema, employeeListSchema, hireDraftRequestSchema, hireDraftResponseSchema, type EmployeeDetail, type EmployeeList, type HireDraftResponse } from '@ttl-hr/contracts';
import { z } from 'zod';
import type { AuthenticatedRequest } from '../auth/session.guard';
import { SessionGuard } from '../auth/session.guard';
import { AuthService } from '../auth/auth.service';
import { getConfig } from '../config';
import { PeopleService } from './people.service';
import { AccessService } from '../access/access.service';

function localOnly(): void {
  if (getConfig().appEnv !== 'local') throw new ServiceUnavailableException('Кадровый модуль пока доступен только локально');
}

@Controller()
@UseGuards(SessionGuard)
export class PeopleController {
  constructor(private readonly people: PeopleService, private readonly auth: AuthService, private readonly access: AccessService) {}

  @Get('employees')
  async list(@Req() req: AuthenticatedRequest, @Query('limit') rawLimit?: string, @Query('offset') rawOffset?: string): Promise<EmployeeList> {
    localOnly();
    const limit = rawLimit === undefined ? 50 : Number(rawLimit);
    const offset = rawOffset === undefined ? 0 : Number(rawOffset);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100 || !Number.isInteger(offset) || offset < 0) throw new BadRequestException('Неверная пагинация');
    return employeeListSchema.parse(await this.people.list(limit,offset,req.auth.user));
  }

  @Get('employees/:id')
  async detail(@Req() req: AuthenticatedRequest, @Param('id') id: string): Promise<EmployeeDetail> {
    localOnly();
    if (!z.uuid().safeParse(id).success) throw new BadRequestException('Неверный идентификатор');
    return employeeDetailSchema.parse(await this.people.detail(id,req.auth.user));
  }

  @Post('personnel-change-drafts')
  @HttpCode(201)
  async create(@Body() body: unknown, @Req() req: AuthenticatedRequest): Promise<HireDraftResponse> {
    localOnly();
    if (req.auth.user.role !== 'hr_specialist' && req.auth.user.role !== 'hr_admin') throw new ForbiddenException('Создание проекта доступно кадровику');
    if (req.headers.origin !== getConfig().appOrigin || !this.auth.verifyCsrf(req.auth.rawToken, req.headers['x-csrf-token'])) {
      throw new ForbiddenException('Недопустимый источник запроса');
    }
    const parsed = hireDraftRequestSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Проверьте данные сотрудника и назначения');
    await this.access.assertCanCreateDraft(req.auth.user,parsed.data.assignments.map((assignment)=>assignment.positionId));
    return hireDraftResponseSchema.parse(await this.people.createHireDraft(parsed.data, req.auth.user.id));
  }
}
