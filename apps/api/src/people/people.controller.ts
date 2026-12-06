import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { appointmentHistorySchema, assignPrimaryDraftRequestSchema, birthdaysSchema, employeeDetailSchema, employeeListSchema, employeePrimaryFilterSchema, endSecondaryDraftRequestSchema, hireDraftRequestSchema,
  transferPrimaryDraftRequestSchema,
  terminateEmployeeDraftRequestSchema,
  updateEmployeeProfileRequestSchema,
  hireDraftResponseSchema, type AppointmentHistory, type Birthdays, type EmployeeDetail, type EmployeeList, type HireDraftResponse } from '@ttl-hr/contracts';
import { z } from 'zod';
import type { AuthenticatedRequest } from '../auth/session.guard';
import { SessionGuard } from '../auth/session.guard';
import { AuthService } from '../auth/auth.service';
import { getConfig } from '../config';
import { PeopleService } from './people.service';
import { AccessService } from '../access/access.service';
import { assertCoreModulesEnabled } from '../release-gates';

function localOnly(): void { assertCoreModulesEnabled(); }

@Controller()
@UseGuards(SessionGuard)
export class PeopleController {
  constructor(private readonly people: PeopleService, private readonly auth: AuthService, private readonly access: AccessService) {}

  private assertMutation(req:AuthenticatedRequest):void {
    if (!['platform_admin','hr_specialist','hr_admin'].includes(req.auth.user.role)) {
      throw new ForbiddenException('Создание проекта доступно кадровику или администратору');
    }
    if (req.headers.origin !== getConfig().appOrigin || !this.auth.verifyCsrf(req.auth.rawToken, req.headers['x-csrf-token'])) {
      throw new ForbiddenException('Недопустимый источник запроса');
    }
  }

  @Get('employees')
  async list(@Req() req: AuthenticatedRequest, @Query('limit') rawLimit?: string, @Query('offset') rawOffset?: string,
    @Query('primary') rawPrimary?: string): Promise<EmployeeList> {
    localOnly();
    const limit = rawLimit === undefined ? 50 : Number(rawLimit);
    const offset = rawOffset === undefined ? 0 : Number(rawOffset);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100 || !Number.isInteger(offset) || offset < 0) throw new BadRequestException('Неверная пагинация');
    const primary=employeePrimaryFilterSchema.safeParse(rawPrimary??'all');
    if(!primary.success) throw new BadRequestException('Неверный фильтр основной должности');
    return employeeListSchema.parse(await this.people.list(limit,offset,req.auth.user,primary.data));
  }

  @Get('employees/birthdays')
  async birthdays(@Req() req:AuthenticatedRequest):Promise<Birthdays> {
    localOnly();
    return birthdaysSchema.parse(await this.people.birthdays(req.auth.user));
  }

  @Get('employees/:id')
  async detail(@Req() req: AuthenticatedRequest, @Param('id') id: string): Promise<EmployeeDetail> {
    localOnly();
    if (!z.uuid().safeParse(id).success) throw new BadRequestException('Неверный идентификатор');
    return employeeDetailSchema.parse(await this.people.detail(id,req.auth.user));
  }

  @Patch('employees/:id/profile')
  async updateProfile(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() body:unknown):Promise<EmployeeDetail> {
    localOnly();
    if (!z.uuid().safeParse(id).success) throw new BadRequestException('Неверный идентификатор');
    if (req.headers.origin!==getConfig().appOrigin ||
      !this.auth.verifyCsrf(req.auth.rawToken,req.headers['x-csrf-token'])) {
      throw new ForbiddenException('Недопустимый источник запроса');
    }
    const parsed=updateEmployeeProfileRequestSchema.safeParse(body);
    if(!parsed.success) throw new BadRequestException('Проверьте поля карточки и основание изменения');
    await this.people.updateProfile(id,parsed.data,req.auth.user);
    return employeeDetailSchema.parse(await this.people.detail(id,req.auth.user));
  }

  @Get('employees/:id/appointments/as-of')
  async appointmentHistory(@Req() req:AuthenticatedRequest,@Param('id') id:string,
    @Query('date') date?:string,@Query('recordedAt') recordedAt?:string):Promise<AppointmentHistory> {
    localOnly();
    if (!z.uuid().safeParse(id).success) throw new BadRequestException('Неверный идентификатор');
    if (!date || !z.iso.date().safeParse(date).success) throw new BadRequestException('Укажите корректную дату');
    if (recordedAt && !z.iso.datetime({offset:true}).safeParse(recordedAt).success) {
      throw new BadRequestException('Укажите корректное время учёта');
    }
    const normalizedRecordedAt=recordedAt ? new Date(recordedAt).toISOString() : undefined;
    return appointmentHistorySchema.parse(await this.people.appointmentHistory(id,date,req.auth.user,normalizedRecordedAt));
  }

  @Post('personnel-change-drafts')
  @HttpCode(201)
  async create(@Body() body: unknown, @Req() req: AuthenticatedRequest): Promise<HireDraftResponse> {
    localOnly();
    this.assertMutation(req);
    const parsed = hireDraftRequestSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Проверьте данные сотрудника и назначения');
    await this.access.assertCanCreateDraft(req.auth.user,parsed.data.assignments.map((assignment)=>assignment.positionId), true);
    return hireDraftResponseSchema.parse(await this.people.createHireDraft(parsed.data, req.auth.user.id));
  }

  @Post('employees/:employeeId/appointments/:appointmentId/end-drafts')
  @HttpCode(201)
  async endSecondary(@Body() body:unknown,@Req() req:AuthenticatedRequest,
    @Param('employeeId') employeeId:string,@Param('appointmentId') appointmentId:string):Promise<HireDraftResponse> {
    localOnly();this.assertMutation(req);
    if (!z.uuid().safeParse(employeeId).success || !z.uuid().safeParse(appointmentId).success) {
      throw new BadRequestException('Неверный идентификатор назначения');
    }
    const parsed=endSecondaryDraftRequestSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Проверьте дату и основание завершения');
    return hireDraftResponseSchema.parse(await this.people.createEndSecondaryDraft(
      employeeId,appointmentId,parsed.data,req.auth.user));
  }

  @Post('employees/:employeeId/appointments/:appointmentId/transfer-drafts')
  @HttpCode(201)
  async transferPrimary(@Body() body:unknown,@Req() req:AuthenticatedRequest,
    @Param('employeeId') employeeId:string,@Param('appointmentId') appointmentId:string):Promise<HireDraftResponse> {
    localOnly();this.assertMutation(req);
    if (!z.uuid().safeParse(employeeId).success || !z.uuid().safeParse(appointmentId).success) {
      throw new BadRequestException('Неверный идентификатор назначения');
    }
    const parsed=transferPrimaryDraftRequestSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Проверьте новую должность, ставку, дату и основание');
    return hireDraftResponseSchema.parse(await this.people.createTransferPrimaryDraft(
      employeeId,appointmentId,parsed.data,req.auth.user));
  }

  @Post('employees/:employeeId/primary-assignment-drafts')
  @HttpCode(201)
  async assignPrimary(@Body() body:unknown,@Req() req:AuthenticatedRequest,
    @Param('employeeId') employeeId:string):Promise<HireDraftResponse> {
    localOnly();this.assertMutation(req);
    if (!z.uuid().safeParse(employeeId).success) throw new BadRequestException('Неверный идентификатор сотрудника');
    const parsed=assignPrimaryDraftRequestSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Проверьте должность, ставку, дату и основание');
    return hireDraftResponseSchema.parse(await this.people.createAssignPrimaryDraft(employeeId,parsed.data,req.auth.user));
  }

  @Post('employees/:employeeId/termination-drafts')
  @HttpCode(201)
  async terminateEmployee(@Body() body:unknown,@Req() req:AuthenticatedRequest,
    @Param('employeeId') employeeId:string):Promise<HireDraftResponse> {
    localOnly();this.assertMutation(req);
    if (!z.uuid().safeParse(employeeId).success) throw new BadRequestException('Неверный идентификатор сотрудника');
    const parsed=terminateEmployeeDraftRequestSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Проверьте последний рабочий день и основание увольнения');
    return hireDraftResponseSchema.parse(await this.people.createTerminationDraft(employeeId,parsed.data,req.auth.user));
  }
}
