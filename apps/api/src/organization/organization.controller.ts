import { BadRequestException,Body,Controller,ForbiddenException,Get,HttpCode,Param,ParseUUIDPipe,Post,Req,UseGuards } from '@nestjs/common';
import { createOrganizationChangeRequestSchema,organizationChangeRequestSchema,organizationChangeRequestsSchema,
  organizationTreeSchema,staffingChangeDecisionSchema,type OrganizationTree } from '@ttl-hr/contracts';
import { AuthService } from '../auth/auth.service';
import type { AuthenticatedRequest } from '../auth/session.guard';
import { SessionGuard } from '../auth/session.guard';
import { getConfig } from '../config';
import { OrganizationService } from './organization.service';
import { assertCoreModulesEnabled } from '../release-gates';
import { z } from 'zod';

@Controller('organization')
@UseGuards(SessionGuard)
export class OrganizationController {
  constructor(private readonly organization:OrganizationService,private readonly auth:AuthService){}

  @Get('tree')
  async tree(): Promise<OrganizationTree> {
    assertCoreModulesEnabled();
    return organizationTreeSchema.parse(await this.organization.tree());
  }

  @Get('change-requests')
  async requests(@Req() req:AuthenticatedRequest){
    assertCoreModulesEnabled();
    return organizationChangeRequestsSchema.parse(await this.organization.requests(req.auth.user));
  }

  @Post('change-requests')
  @HttpCode(201)
  async createRequest(@Req() req:AuthenticatedRequest,@Body() body:unknown){
    assertCoreModulesEnabled();
    if(req.headers.origin!==getConfig().appOrigin||!this.auth.verifyCsrf(req.auth.rawToken,req.headers['x-csrf-token']))
      throw new ForbiddenException('Недопустимый источник запроса');
    const parsed=createOrganizationChangeRequestSchema.safeParse(body);
    if(!parsed.success)throw new BadRequestException(parsed.error.issues[0]?.message??'Проверьте проект изменения структуры');
    return organizationChangeRequestSchema.parse(await this.organization.createRequest(parsed.data,req.auth.user));
  }

  @Post('change-requests/:id/director-decision')
  @HttpCode(200)
  async decide(@Req() req:AuthenticatedRequest,@Param('id',new ParseUUIDPipe()) id:string,@Body() body:unknown){
    assertCoreModulesEnabled();
    if(req.headers.origin!==getConfig().appOrigin||!this.auth.verifyCsrf(req.auth.rawToken,req.headers['x-csrf-token']))
      throw new ForbiddenException('Недопустимый источник запроса');
    const parsed=(req.auth.user.role==='platform_admin'
      ?z.strictObject({decision:z.enum(['approve','reject']),reason:z.string().trim().max(1000).optional(),
        orderNumber:z.string().trim().max(100).optional(),orderDate:z.iso.date().optional()}).superRefine((value,ctx)=>{
          if(value.decision==='reject'&&(!value.reason||value.reason.length<3))
            ctx.addIssue({code:'custom',path:['reason'],message:'Для отклонения укажите причину'});
        })
      :staffingChangeDecisionSchema).safeParse(body);
    if(!parsed.success)throw new BadRequestException(parsed.error.issues[0]?.message??'Проверьте решение');
    return organizationChangeRequestSchema.parse(await this.organization.decide(id,parsed.data,req.auth.user));
  }
}
