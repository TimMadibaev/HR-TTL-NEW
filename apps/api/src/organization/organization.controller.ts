import { BadRequestException,Body,Controller,ForbiddenException,Get,HttpCode,Param,ParseUUIDPipe,Post,Req,
  ServiceUnavailableException,UseGuards } from '@nestjs/common';
import { createOrganizationChangeRequestSchema,organizationChangeRequestSchema,organizationChangeRequestsSchema,
  organizationTreeSchema,staffingChangeDecisionSchema,type OrganizationTree } from '@ttl-hr/contracts';
import { AuthService } from '../auth/auth.service';
import type { AuthenticatedRequest } from '../auth/session.guard';
import { SessionGuard } from '../auth/session.guard';
import { getConfig } from '../config';
import { OrganizationService } from './organization.service';

@Controller('organization')
@UseGuards(SessionGuard)
export class OrganizationController {
  constructor(private readonly organization:OrganizationService,private readonly auth:AuthService){}

  @Get('tree')
  async tree(): Promise<OrganizationTree> {
    if (getConfig().appEnv !== 'local') {
      throw new ServiceUnavailableException('Публикация структуры в production ещё не включена');
    }
    return organizationTreeSchema.parse(await this.organization.tree());
  }

  @Get('change-requests')
  async requests(@Req() req:AuthenticatedRequest){
    if(getConfig().appEnv!=='local')throw new ServiceUnavailableException('Изменения структуры пока доступны только локально');
    return organizationChangeRequestsSchema.parse(await this.organization.requests(req.auth.user));
  }

  @Post('change-requests')
  @HttpCode(201)
  async createRequest(@Req() req:AuthenticatedRequest,@Body() body:unknown){
    if(getConfig().appEnv!=='local')throw new ServiceUnavailableException('Изменения структуры пока доступны только локально');
    if(req.headers.origin!==getConfig().appOrigin||!this.auth.verifyCsrf(req.auth.rawToken,req.headers['x-csrf-token']))
      throw new ForbiddenException('Недопустимый источник запроса');
    const parsed=createOrganizationChangeRequestSchema.safeParse(body);
    if(!parsed.success)throw new BadRequestException(parsed.error.issues[0]?.message??'Проверьте проект изменения структуры');
    return organizationChangeRequestSchema.parse(await this.organization.createRequest(parsed.data,req.auth.user));
  }

  @Post('change-requests/:id/director-decision')
  @HttpCode(200)
  async decide(@Req() req:AuthenticatedRequest,@Param('id',new ParseUUIDPipe()) id:string,@Body() body:unknown){
    if(getConfig().appEnv!=='local')throw new ServiceUnavailableException('Изменения структуры пока доступны только локально');
    if(req.headers.origin!==getConfig().appOrigin||!this.auth.verifyCsrf(req.auth.rawToken,req.headers['x-csrf-token']))
      throw new ForbiddenException('Недопустимый источник запроса');
    await this.auth.requireFreshReauth(req.auth);
    const parsed=staffingChangeDecisionSchema.safeParse(body);
    if(!parsed.success)throw new BadRequestException(parsed.error.issues[0]?.message??'Проверьте решение');
    return organizationChangeRequestSchema.parse(await this.organization.decide(id,parsed.data,req.auth.user));
  }
}
