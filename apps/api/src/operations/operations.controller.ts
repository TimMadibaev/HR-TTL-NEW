import { BadRequestException,Controller,ForbiddenException,Get,HttpCode,Param,Post,Req,UseGuards } from '@nestjs/common';
import { operationalIncidentSchema,operationalIncidentsSchema } from '@ttl-hr/contracts';
import type { AuthenticatedRequest } from '../auth/session.guard';
import { SessionGuard } from '../auth/session.guard';
import { AuthService } from '../auth/auth.service';
import { getConfig } from '../config';
import { OperationsService } from './operations.service';

@Controller('operations/incidents')
@UseGuards(SessionGuard)
export class OperationsController{
  constructor(private readonly operations:OperationsService,private readonly auth:AuthService){}
  private mutation(req:AuthenticatedRequest):void{
    if(req.headers.origin!==getConfig().appOrigin||!this.auth.verifyCsrf(req.auth.rawToken,req.headers['x-csrf-token']))
      throw new ForbiddenException('Недопустимый источник запроса');
  }
  @Get()
  async list(@Req() req:AuthenticatedRequest){return operationalIncidentsSchema.parse(await this.operations.list(req.auth.user));}
  @Post(':id/retry') @HttpCode(200)
  async retry(@Req() req:AuthenticatedRequest,@Param('id') id:string){
    if(!/^\d+$/.test(id))throw new BadRequestException('Неверный идентификатор инцидента');
    this.mutation(req);return operationalIncidentSchema.parse(await this.operations.retry(id,req.auth.user));
  }
}
