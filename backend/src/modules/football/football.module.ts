import { Module } from '@nestjs/common';
import { HttpModule } from '@nestjs/axios';

import { FootballController } from './football.controller';
import { FootballService } from './football.service';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { NotificationsModule } from '../notifications/notifications.module';

@Module({
  imports: [HttpModule, PrismaModule, NotificationsModule],
  controllers: [FootballController],
  providers: [FootballService],
  exports: [FootballService],
})
export class FootballModule {}
