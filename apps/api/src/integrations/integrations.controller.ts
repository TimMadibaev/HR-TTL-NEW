import { Controller,Get,Query,Req,Res,UseGuards } from '@nestjs/common';
import { integrationEmployeesPageSchema,type IntegrationEmployeesPage } from '@ttl-hr/contracts';
import type { Response } from 'express';
import { IntegrationGuard,type IntegrationRequest } from './integration.guard';
import { IntegrationsService } from './integrations.service';

@Controller('integrations')
@UseGuards(IntegrationGuard)
export class IntegrationsController {
  constructor(private readonly integrations:IntegrationsService){}

  @Get('employees')
  async employees(@Req() request:IntegrationRequest,@Res({passthrough:true}) response:Response,
    @Query('fields') fields?:string,@Query('limit') limit?:string,@Query('cursor') cursor?:string,
    @Query('status') status?:string):Promise<IntegrationEmployeesPage>{
    response.setHeader('Cache-Control','private, no-store');response.setHeader('X-Content-Type-Options','nosniff');
    response.setHeader('Vary','Authorization, X-TTL-Integration-ID');
    return integrationEmployeesPageSchema.parse(await this.integrations.employees(request.integrationClient,
      {fields,limit,cursor,status}));
  }
}
