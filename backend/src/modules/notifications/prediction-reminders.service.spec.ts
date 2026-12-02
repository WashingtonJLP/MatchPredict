import { ConfigService } from '@nestjs/config';
import { FixtureStatus } from '@prisma/client';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PrismaService } from '../../common/prisma/prisma.service';
import {
  Delivery,
  NotificationDeliveryService,
} from './notification-delivery.service';
import { PredictionRemindersService } from './prediction-reminders.service';
import { WebPushProvider } from './web-push.provider';

const fixtures: { id: string; kickoff: Date; status: FixtureStatus }[] = [
  {
    id: 'one',
    kickoff: new Date('2026-11-21T19:00:00Z'),
    status: FixtureStatus.NS,
  },
  {
    id: 'two',
    kickoff: new Date('2026-11-21T21:00:00Z'),
    status: FixtureStatus.NS,
  },
];

describe('PredictionRemindersService', () => {
  let directory: string;
  let stateFile: string;
  let service: PredictionRemindersService;
  let schedule: typeof fixtures;
  const findFirst = jest.fn();
  const findFixtures = jest.fn();
  const findUsers = jest.fn();
  const sendBatch = jest.fn();
  const prisma = {
    pushSubscription: { findFirst },
    fixture: { findMany: findFixtures },
    user: { findMany: findUsers },
  } as unknown as PrismaService;

  function makeService() {
    return new PredictionRemindersService(
      prisma,
      { publicKey: 'configured' } as WebPushProvider,
      {
        sendBatch,
      } as unknown as NotificationDeliveryService,
      new ConfigService({ PUSH_REMINDER_STATE_FILE: stateFile }),
    );
  }

  async function runTimers(minutes: number) {
    await jest.advanceTimersByTimeAsync(minutes * 60_000);
    await service.reconcile();
  }

  beforeEach(async () => {
    jest.resetAllMocks();
    sendBatch.mockResolvedValue(undefined);
    jest.useFakeTimers().setSystemTime(new Date('2026-11-21T16:00:00Z'));
    directory = await mkdtemp(join(tmpdir(), 'matchpredict-reminder-'));
    stateFile = join(directory, 'reminders.json');
    schedule = [...fixtures];
    findFirst.mockResolvedValue({ id: 'device' });
    findFixtures.mockImplementation(
      ({
        where,
      }: {
        where: { status: FixtureStatus; kickoff: { gt: Date; lte: Date } };
      }) =>
        schedule.filter(
          (fixture) =>
            fixture.status === where.status &&
            fixture.kickoff > where.kickoff.gt &&
            fixture.kickoff <= where.kickoff.lte,
        ),
    );
    findUsers.mockResolvedValue([]);
    service = makeService();
    await service.onModuleInit();
  });

  afterEach(async () => {
    service.onModuleDestroy();
    jest.useRealTimers();
    await rm(directory, { recursive: true, force: true });
  });

  it('consolida o dia, aplica filtros da competência e ignora usuários que já palpitaram', async () => {
    findUsers.mockResolvedValue([
      { pushSubscriptions: [{ id: 'a' }, { id: 'b' }], predictions: [] },
      {
        pushSubscriptions: [{ id: 'complete' }],
        predictions: [{ fixtureId: 'one' }, { fixtureId: 'two' }],
      },
      {
        pushSubscriptions: [{ id: 'partial' }],
        predictions: [{ fixtureId: 'one' }],
      },
    ]);
    await service.reconcile();
    expect(findUsers).not.toHaveBeenCalled();
    await runTimers(60);
    expect(findUsers).toHaveBeenCalledTimes(1);
    expect(findUsers).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          disabledAt: null,
          notificationPreference: { enabled: true, predictions: true },
          participations: {
            some: {
              status: 'ACTIVE',
              period: {
                status: 'OPEN',
                referenceYear: 2026,
                referenceMonth: 11,
                startsAt: { lte: fixtures[0].kickoff },
                endsAt: { gt: fixtures[1].kickoff },
              },
            },
          },
        }),
      }),
    );
    expect(sendBatch).toHaveBeenCalledTimes(1);
    const sent = sendBatch.mock.calls[0][0] as Delivery[];
    expect(
      sent.map(({ subscription, message }) => [subscription.id, message.body]),
    ).toEqual([
      [
        'a',
        'Você ainda tem 2 jogos sem palpite. O próximo começa às 16:00 (Brasília).',
      ],
      [
        'b',
        'Você ainda tem 2 jogos sem palpite. O próximo começa às 16:00 (Brasília).',
      ],
      [
        'partial',
        'Você ainda tem 1 jogo sem palpite. O próximo começa às 18:00 (Brasília).',
      ],
    ]);
  });

  it('reagenda após mudar o horário, restaura a agenda após reinício e deduplica depois do disparo', async () => {
    schedule = [fixtures[0]];
    await service.reconcile();
    schedule = [{ ...fixtures[0], kickoff: new Date('2026-11-22T21:00:00Z') }];
    await service.reconcile();
    await runTimers(60);
    expect(findUsers).not.toHaveBeenCalled();
    service.onModuleDestroy();
    service = makeService();
    await service.onModuleInit();
    await runTimers(26 * 60);
    expect(findUsers).toHaveBeenCalledTimes(1);
    service.onModuleDestroy();
    service = makeService();
    await service.onModuleInit();
    await runTimers(10);
    expect(findUsers).toHaveBeenCalledTimes(1);
    const state = JSON.parse(await readFile(stateFile, 'utf8')) as {
      completed: string[];
    };
    expect(state.completed).toEqual(['2026-11-22']);
  });

  it.each([FixtureStatus.POSTPONED, FixtureStatus.CANCELLED])(
    'não envia partida com estado %s revalidado na hora',
    async (status) => {
      schedule = [fixtures[0]];
      await service.reconcile();
      schedule = [{ ...fixtures[0], status }];
      await runTimers(60);
      expect(findUsers).not.toHaveBeenCalled();
      expect(sendBatch).not.toHaveBeenCalled();
    },
  );

  it('sem opt-in não agenda e não volta a consultar o banco com o relógio', async () => {
    findFirst.mockResolvedValue(null);
    await service.reconcile();
    await jest.advanceTimersByTimeAsync(180 * 60_000);
    expect(findFirst).toHaveBeenCalledTimes(1);
    expect(findFixtures).not.toHaveBeenCalled();
    expect(findUsers).not.toHaveBeenCalled();
  });
});
