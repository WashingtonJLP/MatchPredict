import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { FixtureStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { ScoreEngineService } from '../../common/score-engine/score-engine.service';
import { NotificationEventsService } from '../notifications/notification-events.service';

@Injectable()
export class PredictionProcessorService {
  private readonly logger = new Logger(PredictionProcessorService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly scoreEngine: ScoreEngineService,
    private readonly notifications: NotificationEventsService,
  ) {}

  async processFixture(fixtureId: string) {
    const fixture = await this.prisma.fixture.findUnique({
      where: {
        id: fixtureId,
      },
    });

    if (!fixture) {
      throw new NotFoundException('Partida não encontrada.');
    }

    if (fixture.processedAt) {
      return {
        fixtureId,
        alreadyProcessed: true,
        predictionsProcessed: 0,
        standingsUpdated: 0,
      };
    }

    if (fixture.status !== FixtureStatus.FT) {
      throw new BadRequestException(
        'A partida ainda não foi finalizada e não pode ser processada.',
      );
    }

    if (fixture.homeGoals === null || fixture.awayGoals === null) {
      throw new BadRequestException(
        'A partida não possui placar final para processamento.',
      );
    }

    const predictions = await this.prisma.prediction.findMany({
      where: {
        fixtureId,
      },
    });
    const affectedUserIds = [
      ...new Set(predictions.map((item) => item.userId)),
    ];

    const scores = new Map<string, number>();
    const result = await this.prisma.$transaction(async (tx) => {
      const fixtureLock = await tx.fixture.updateMany({
        where: {
          id: fixture.id,
          processedAt: null,
        },
        data: {
          processedAt: new Date(),
        },
      });

      if (fixtureLock.count === 0) {
        return {
          alreadyProcessed: true,
          predictionsProcessed: 0,
          standingsUpdated: 0,
        };
      }

      for (const prediction of predictions) {
        const score = this.scoreEngine.calculate(prediction, fixture);
        scores.set(prediction.userId, score.totalPoints);

        await tx.prediction.update({
          where: {
            id: prediction.id,
          },
          data: score,
        });
      }

      for (const userId of affectedUserIds) {
        await this.refreshUserStanding(tx, userId, fixture.seasonId);
      }

      return {
        alreadyProcessed: false,
        predictionsProcessed: predictions.length,
        standingsUpdated: affectedUserIds.length,
      };
    });

    if (!result.alreadyProcessed) {
      try {
        this.notifications.fixtureProcessed(
          fixtureId,
          fixture.homeGoals,
          fixture.awayGoals,
          scores,
        );
      } catch {
        this.logger.warn(
          'Não foi possível enfileirar a notificação de resultado.',
        );
      }
    }
    return { fixtureId, ...result };
  }

  private async refreshUserStanding(
    tx: Prisma.TransactionClient,
    userId: string,
    seasonId: string,
  ) {
    const predictions = await tx.prediction.findMany({
      where: {
        userId,
        fixture: {
          seasonId,
          status: FixtureStatus.FT,
        },
      },
      include: {
        fixture: true,
      },
    });
    const naturalSummary = predictions.reduce(
      (acc, prediction) => {
        const score = this.scoreEngine.calculate(
          {
            homeGoals: prediction.homeGoals,
            awayGoals: prediction.awayGoals,
          },
          {
            homeGoals: prediction.fixture.homeGoals,
            awayGoals: prediction.fixture.awayGoals,
          },
        );

        return {
          scorePoints: acc.scorePoints + score.scorePoints,
          totalPoints: acc.totalPoints + score.totalPoints,
          exactScores: acc.exactScores + Number(score.exactScore),
          correctWinners: acc.correctWinners + Number(score.correctWinner),
          wrongPredictions: acc.wrongPredictions + Number(!score.correctWinner),
        };
      },
      {
        scorePoints: 0,
        totalPoints: 0,
        exactScores: 0,
        correctWinners: 0,
        wrongPredictions: 0,
      },
    );
    const standing = await tx.standing.findUnique({
      where: {
        seasonId_userId: {
          seasonId,
          userId,
        },
      },
      select: {
        adjustmentPoints: true,
      },
    });
    const adjustmentPoints = standing?.adjustmentPoints ?? 0;
    const summary = {
      ...naturalSummary,
      totalPoints: naturalSummary.totalPoints + adjustmentPoints,
    };

    await tx.standing.upsert({
      where: {
        seasonId_userId: {
          seasonId,
          userId,
        },
      },
      update: summary,
      create: {
        seasonId,
        userId,
        adjustmentPoints,
        ...summary,
      },
    });
  }
}
