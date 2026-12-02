import { Module } from '@nestjs/common';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { NotificationDeliveryService } from './notification-delivery.service';
import { NotificationEventsService } from './notification-events.service';
import { NotificationSettingsService } from './notification-settings.service';
import { NotificationsController } from './notifications.controller';
import { PredictionRemindersService } from './prediction-reminders.service';
import { WebPushProvider } from './web-push.provider';

@Module({
  imports: [PrismaModule],
  controllers: [NotificationsController],
  providers: [
    WebPushProvider,
    NotificationDeliveryService,
    NotificationEventsService,
    NotificationSettingsService,
    PredictionRemindersService,
  ],
  exports: [NotificationEventsService, PredictionRemindersService],
})
export class NotificationsModule {}
