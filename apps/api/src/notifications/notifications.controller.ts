import { BadRequestException, Controller, ForbiddenException, Get, HttpCode, Param, Post, Query, Req,
  ServiceUnavailableException, UseGuards } from '@nestjs/common';
import { notificationSchema, notificationsSchema, notificationUnreadCountSchema } from '@ttl-hr/contracts';
import { z } from 'zod';
import { AuthService } from '../auth/auth.service';
import type { AuthenticatedRequest } from '../auth/session.guard';
import { SessionGuard } from '../auth/session.guard';
import { getConfig } from '../config';
import { NotificationsService } from './notifications.service';

function localOnly():void {if(getConfig().appEnv!=='local')throw new ServiceUnavailableException('Уведомления пока доступны только локально');}
@Controller('notifications')
@UseGuards(SessionGuard)
export class NotificationsController {
  constructor(private readonly notifications:NotificationsService,private readonly auth:AuthService){}
  private mutation(req:AuthenticatedRequest):void {
    if(req.headers.origin!==getConfig().appOrigin||!this.auth.verifyCsrf(req.auth.rawToken,req.headers['x-csrf-token']))
      throw new ForbiddenException('Недопустимый источник запроса');
  }
  @Get()
  async list(@Req() req:AuthenticatedRequest,@Query('filter') rawFilter?:string,@Query('limit') rawLimit?:string){
    localOnly();const filter=z.enum(['all','unread']).safeParse(rawFilter??'all');
    const limit=z.coerce.number().int().min(1).max(100).safeParse(rawLimit??50);
    if(!filter.success||!limit.success)throw new BadRequestException('Неверный фильтр уведомлений');
    return notificationsSchema.parse(await this.notifications.list(req.auth.user,filter.data,limit.data));
  }
  @Get('unread-count')
  async unreadCount(@Req() req:AuthenticatedRequest){localOnly();return notificationUnreadCountSchema.parse(
    await this.notifications.unreadCount(req.auth.user));}
  @Post(':id/read')
  @HttpCode(200)
  async read(@Req() req:AuthenticatedRequest,@Param('id') id:string){localOnly();this.mutation(req);
    if(!z.uuid().safeParse(id).success)throw new BadRequestException('Неверный идентификатор');
    return notificationSchema.parse(await this.notifications.read(id,req.auth.user));}
  @Post('read-all')
  @HttpCode(200)
  async readAll(@Req() req:AuthenticatedRequest){localOnly();this.mutation(req);return notificationUnreadCountSchema.parse(
    await this.notifications.readAll(req.auth.user));}
}
