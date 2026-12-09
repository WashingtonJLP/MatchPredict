import { Controller, Get, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerModule } from '@nestjs/throttler';

import { PrismaModule } from './common/prisma/prisma.module';
import { UsersModule } from './modules/users/users.module';
import { AuthModule } from './modules/auth/auth.module';
import { FootballModule } from './modules/football/football.module';
import { PredictionsModule } from './modules/predictions/predictions.module';
import { StandingsModule } from './modules/standings/standings.module';
import { RoundsModule } from './modules/rounds/rounds.module';
import { DailyGamesModule } from './modules/daily-games/daily-games.module';
import { CompetitionsModule } from './modules/competitions/competitions.module';
import { ParticipationsModule } from './modules/participations/participations.module';
import { PaymentsModule } from './modules/payments/payments.module';
import { AdminModule } from './modules/admin/admin.module';

@Controller('healthz')
export class HealthController {
  @Get()
  check() {
    return { status: 'ok' };
  }
}

@Module({
  controllers: [HealthController],
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '.env',
    }),

    ScheduleModule.forRoot(),

    ThrottlerModule.forRoot([
      {
        ttl: 60_000,
        limit: 60,
      },
    ]),

    PrismaModule,

    UsersModule,

    AuthModule,

    FootballModule,

    DailyGamesModule,

    CompetitionsModule,

    PredictionsModule,

    StandingsModule,
    RoundsModule,

    ParticipationsModule,

    PaymentsModule,

    AdminModule,
  ],
})
export class AppModule {}
