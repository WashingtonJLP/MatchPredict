import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  FixtureStatus,
  ParticipationPeriodStatus,
  ParticipationStatus,
} from '@prisma/client';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { PrismaService } from '../../common/prisma/prisma.service';
import { activeSeasonWhere } from '../../common/prisma/query-presets';
import {
  getParticipationPeriodForDate,
  PARTICIPATION_TIME_ZONE,
} from '../participations/participation-period';
import {
  Delivery,
  NotificationDeliveryService,
  subscribedTo,
} from './notification-delivery.service';
import { WebPushProvider } from './web-push.provider';

const hour = 3_600_000;
const day = 24 * hour;
const matchDate = new Intl.DateTimeFormat('sv-SE', {
  timeZone: PARTICIPATION_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const kickoffTime = new Intl.DateTimeFormat('pt-BR', {
  timeZone: PARTICIPATION_TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
});
type Reminder = {
  date: string;
  kickoff: number;
  runAt: number;
  retries?: number;
};
type ReminderState = { jobs: Reminder[]; completed: string[] };
const isoDate = /^\d{4}-\d{2}-\d{2}$/;

function isReminderState(value: unknown): value is ReminderState {
  if (
    !value ||
    typeof value !== 'object' ||
    !('jobs' in value) ||
    !('completed' in value)
  )
    return false;
  return (
    Array.isArray(value.jobs) &&
    value.jobs.every(
      (job: Partial<Reminder> | null) =>
        !!job &&
        typeof job.date === 'string' &&
        isoDate.test(job.date) &&
        Number.isFinite(job.runAt) &&
        Number.isFinite(job.kickoff),
    ) &&
    Array.isArray(value.completed) &&
    value.completed.every(
      (date: unknown) => typeof date === 'string' && isoDate.test(date),
    )
  );
}

function reminderFor(kickoff: Date): Reminder {
  return {
    date: matchDate.format(kickoff),
    kickoff: kickoff.getTime(),
    runAt: Math.max(
      kickoff.getTime() - 2 * hour,
      getParticipationPeriodForDate(kickoff).startsAt.getTime(),
    ),
  };
}

@Injectable()
export class PredictionRemindersService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(PredictionRemindersService.name);
  private readonly stateFile: string;
  private state: ReminderState = { jobs: [], completed: [] };
  private chain = Promise.resolve();
  private timer?: NodeJS.Timeout;
  private stopped = false;
  private refreshPending = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly push: WebPushProvider,
    private readonly delivery: NotificationDeliveryService,
    config: ConfigService,
  ) {
    this.stateFile = resolve(
      config.get<string>('PUSH_REMINDER_STATE_FILE') ||
        '.notification-data/reminders.json',
    );
  }

  async onModuleInit() {
    if (!this.push.publicKey) return;
    try {
      const state: unknown = JSON.parse(await readFile(this.stateFile, 'utf8'));
      if (!isReminderState(state)) throw new Error('Agenda inválida.');
      this.state = state;
      this.arm();
    } catch (error) {
      this.state = { jobs: [], completed: [] };
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        this.logger.warn(
          'Agenda de lembretes ilegível. A próxima sincronização vai reconstruí-la.',
        );
      }
    }
  }

  onModuleDestroy() {
    this.stopped = true;
    clearTimeout(this.timer);
  }

  // Chamado somente por sincronizações que já acessaram o banco ou mudanças de opt-in.
  reconcile() {
    if (!this.push.publicKey || this.stopped || this.refreshPending) return;
    this.refreshPending = true;
    return this.serial(async () => {
      this.refreshPending = false;
      const now = new Date();
      const audience = await this.prisma.pushSubscription.findFirst({
        where: subscribedTo('predictions', now),
        select: { id: true },
      });
      const fixtures = audience
        ? await this.prisma.fixture.findMany({
            where: {
              season: activeSeasonWhere,
              status: FixtureStatus.NS,
              kickoff: { gt: now, lte: new Date(now.getTime() + 32 * day) },
            },
            orderBy: { kickoff: 'asc' },
            select: { kickoff: true },
          })
        : [];
      const completed = this.state.completed.filter(
        (date) => date >= matchDate.format(now),
      );
      const jobs = new Map<string, Reminder>();
      for (const { kickoff } of fixtures) {
        const reminder = reminderFor(kickoff);
        if (!completed.includes(reminder.date) && !jobs.has(reminder.date))
          jobs.set(reminder.date, reminder);
      }
      await this.save({ jobs: [...jobs.values()], completed });
    });
  }

  private serial(work: () => Promise<void>) {
    this.chain = this.chain
      .then(async () => {
        if (!this.stopped) await work();
      })
      .catch(() => {
        this.logger.warn(
          'Falha ao atualizar ou executar a agenda de lembretes.',
        );
      })
      .finally(() => {
        this.arm();
      });
    return this.chain;
  }

  private arm() {
    clearTimeout(this.timer);
    const job = this.state.jobs[0];
    if (!job || this.stopped) return;
    const wait = Math.max(0, job.runAt - Date.now());
    this.timer = setTimeout(
      () => {
        if (wait > 2_147_483_647) return this.arm();
        void this.serial(async () => {
          if (this.state.jobs.includes(job)) await this.run(job);
        });
      },
      Math.min(wait, 2_147_483_647),
    );
    this.timer.unref();
  }

  private async save(next: ReminderState) {
    next.jobs.sort((left, right) => left.runAt - right.runAt);
    const json = JSON.stringify(next);
    if (json === JSON.stringify(this.state)) return;
    await mkdir(dirname(this.stateFile), { recursive: true });
    const temporary = `${this.stateFile}.tmp`;
    await writeFile(temporary, json, { mode: 0o600 });
    await rename(temporary, this.stateFile);
    this.state = next;
  }

  private async run(job: Reminder) {
    const remaining = this.state.jobs.filter((candidate) => candidate !== job);
    const now = new Date();
    try {
      if (job.date < matchDate.format(now)) {
        await this.save({ ...this.state, jobs: remaining });
        return;
      }
      const fixtures = (
        await this.prisma.fixture.findMany({
          where: {
            season: activeSeasonWhere,
            status: FixtureStatus.NS,
            kickoff: { gt: now, lte: new Date(now.getTime() + 26 * hour) },
          },
          orderBy: { kickoff: 'asc' },
          select: { id: true, kickoff: true },
        })
      ).filter(({ kickoff }) => matchDate.format(kickoff) === job.date);
      if (!fixtures.length) {
        await this.save({ ...this.state, jobs: remaining });
        return;
      }
      const actual = reminderFor(fixtures[0].kickoff);
      if (actual.runAt > now.getTime()) {
        await this.save({ ...this.state, jobs: [...remaining, actual] });
        return;
      }
      const deliveries = await this.findDeliveries(fixtures, job.date, now);
      // Reserva a data antes do envio para um restart não repetir a notificação.
      await this.save({
        jobs: remaining,
        completed: [...this.state.completed, job.date],
      });
      if (deliveries.length) {
        void this.delivery.sendBatch(deliveries).catch(() => {
          this.logger.warn('Falha no envio do lembrete de palpites.');
        });
      }
    } catch {
      this.logger.warn('Falha ao preparar lembrete de palpites.');
      const retries = job.retries ?? 0;
      const runAt = Date.now() + 60_000;
      const jobs =
        retries < 2 && runAt < job.kickoff
          ? [...remaining, { ...job, runAt, retries: retries + 1 }]
          : remaining;
      try {
        await this.save({ ...this.state, jobs });
      } catch {
        // Uma agenda inacessível não pode causar um loop de consultas no Neon.
        this.state = { ...this.state, jobs: remaining };
        this.logger.warn('Não foi possível gravar a agenda de lembretes.');
      }
    }
  }

  private async findDeliveries(
    fixtures: { id: string; kickoff: Date }[],
    date: string,
    now: Date,
  ): Promise<Delivery[]> {
    const period = getParticipationPeriodForDate(fixtures[0].kickoff);
    const current = getParticipationPeriodForDate(now);
    if (period.startsAt > current.startsAt) return [];
    const validSubscription = subscribedTo('predictions', now);
    const users = await this.prisma.user.findMany({
      where: {
        disabledAt: null,
        notificationPreference: { enabled: true, predictions: true },
        pushSubscriptions: { some: validSubscription },
        participations: {
          some: {
            status: ParticipationStatus.ACTIVE,
            period: {
              status: ParticipationPeriodStatus.OPEN,
              referenceYear: period.referenceYear,
              referenceMonth: period.referenceMonth,
              startsAt: { lte: fixtures[0].kickoff },
              endsAt: { gt: fixtures[fixtures.length - 1].kickoff },
            },
          },
        },
      },
      select: {
        pushSubscriptions: { where: validSubscription },
        predictions: {
          where: { fixtureId: { in: fixtures.map(({ id }) => id) } },
          select: { fixtureId: true },
        },
      },
    });
    return users.flatMap(({ pushSubscriptions, predictions }) => {
      const submitted = new Set(predictions.map(({ fixtureId }) => fixtureId));
      const missing = fixtures.filter(({ id }) => !submitted.has(id));
      if (!missing.length) return [];
      const next = missing[0].kickoff;
      const count =
        missing.length === 1
          ? 'Você ainda tem 1 jogo sem palpite'
          : `Você ainda tem ${missing.length} jogos sem palpite`;
      return pushSubscriptions.map((subscription) => ({
        subscription,
        deadline: next.getTime(),
        message: {
          title: 'Não esqueça seus palpites!',
          body: `${count}. O próximo começa às ${kickoffTime.format(next)} (Brasília).`,
          url: '/predictions',
          tag: `predictions-${date}`,
        },
      }));
    });
  }
}
