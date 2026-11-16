import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, Param, Post,
  Req, ServiceUnavailableException, UseGuards } from '@nestjs/common';
import { createContractDraftRequestSchema, hireDraftResponseSchema, laborContractsSchema,
  type HireDraftResponse, type LaborContract } from '@ttl-hr/contracts';
import { z } from 'zod';
import { AuthService } from '../auth/auth.service';
import { type AuthenticatedRequest, SessionGuard } from '../auth/session.guard';
import { getConfig } from '../config';
import { ContractsService } from './contracts.service';

function localOnly():void {
  if (getConfig().appEnv!=='local') throw new ServiceUnavailableException('Модуль договоров пока доступен только локально');
}

@Controller()
@UseGuards(SessionGuard)
export class ContractsController {
  constructor(private readonly contracts:ContractsService,private readonly auth:AuthService) {}

  private assertMutation(req:AuthenticatedRequest):void {
    if (!['hr_specialist','hr_admin'].includes(req.auth.user.role)) throw new ForbiddenException('Создание договора доступно кадровику');
    if (req.headers.origin!==getConfig().appOrigin || !this.auth.verifyCsrf(req.auth.rawToken,req.headers['x-csrf-token'])) {
      throw new ForbiddenException('Недопустимый источник запроса');
    }
  }

  @Get('employees/:employeeId/contracts')
  async list(@Param('employeeId') employeeId:string,@Req() req:AuthenticatedRequest):Promise<{items:LaborContract[]}> {
    localOnly();
    if (!z.uuid().safeParse(employeeId).success) throw new BadRequestException('Неверный идентификатор сотрудника');
    return laborContractsSchema.parse(await this.contracts.list(employeeId,req.auth.user));
  }

  @Post('employees/:employeeId/contract-drafts')
  @HttpCode(201)
  async create(@Param('employeeId') employeeId:string,@Body() body:unknown,
    @Req() req:AuthenticatedRequest):Promise<HireDraftResponse> {
    localOnly();this.assertMutation(req);
    if (!z.uuid().safeParse(employeeId).success) throw new BadRequestException('Неверный идентификатор сотрудника');
    const parsed=createContractDraftRequestSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Проверьте реквизиты и срок договора');
    return hireDraftResponseSchema.parse(await this.contracts.createDraft(employeeId,parsed.data,req.auth.user));
  }
}
