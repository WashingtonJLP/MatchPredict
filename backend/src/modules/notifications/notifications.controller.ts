import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.type';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { NotificationDeliveryService } from './notification-delivery.service';
import { NotificationSettingsService } from './notification-settings.service';
import { NotificationPreferencesDto, SubscribeDto } from './notifications.dto';
import { PredictionRemindersService } from './prediction-reminders.service';
import { WebPushProvider } from './web-push.provider';

@Controller('notifications')
@ApiTags('Notifications')
@UseGuards(ThrottlerGuard)
export class NotificationsController {
  constructor(
    private readonly settings: NotificationSettingsService,
    private readonly push: WebPushProvider,
    private readonly delivery: NotificationDeliveryService,
    private readonly reminders: PredictionRemindersService,
    private readonly config: ConfigService,
  ) {}

  @Get('public-key')
  @Header('Cache-Control', 'no-store')
  publicKey() {
    return { publicKey: this.push.publicKey };
  }

  @Post('subscriptions')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 12, ttl: 60_000 } })
  @HttpCode(200)
  async subscribe(
    @CurrentUser() user: AuthenticatedUser,
    @Body() input: SubscribeDto,
  ) {
    const subscription = await this.settings.subscribe(user.id, input);
    void this.reminders.reconcile();
    return subscription;
  }

  @Delete('subscriptions/:id')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @HttpCode(204)
  async unsubscribe(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    await this.settings.unsubscribe(user.id, id);
    void this.reminders.reconcile();
  }

  @Get('preferences')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Header('Cache-Control', 'no-store')
  getPreferences(@CurrentUser() user: AuthenticatedUser) {
    return this.settings.getPreferences(user.id);
  }

  @Patch('preferences')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Header('Cache-Control', 'no-store')
  async updatePreferences(
    @CurrentUser() user: AuthenticatedUser,
    @Body() input: NotificationPreferencesDto,
  ) {
    const preferences = await this.settings.updatePreferences(user.id, input);
    if (input.enabled !== undefined || input.predictions !== undefined)
      void this.reminders.reconcile();
    return preferences;
  }

  @Post('test')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  @HttpCode(202)
  sendTest(@CurrentUser() user: AuthenticatedUser) {
    if (
      this.config.get<string>('NODE_ENV') !== 'development' ||
      !this.push.publicKey
    )
      throw new NotFoundException();
    const deadline = Date.now() + 120_000;
    this.delivery.enqueue('development-test', () =>
      this.delivery.sendToUsers(
        undefined,
        new Map([
          [
            user.id,
            {
              title: 'Teste do MatchPredict',
              body: 'Este dispositivo está recebendo notificações.',
              url: '/profile',
              tag: 'matchpredict-test',
            },
          ],
        ]),
        deadline,
      ),
    );
  }
}
