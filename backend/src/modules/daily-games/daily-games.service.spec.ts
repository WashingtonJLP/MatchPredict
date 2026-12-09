import { BadRequestException } from '@nestjs/common';

import { DailyGamesEspnClient } from './daily-games-espn.client';
import { DailyGamesService } from './daily-games.service';
import { DAILY_GAMES_COMPETITIONS } from './types/daily-game.types';
import {
  EspnScoreboardCompetitor,
  EspnScoreboardEvent,
} from './types/espn-scoreboard.types';

describe('DailyGamesService', () => {
  let service: DailyGamesService;
  let getScoreboard: jest.Mock;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-09-01T12:00:00.000Z'));
    getScoreboard = jest.fn().mockResolvedValue(emptyScoreboard());
    service = new DailyGamesService({
      getScoreboard,
    } as unknown as DailyGamesEspnClient);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('mantém as 12 competições, incluindo Copa do Brasil', () => {
    expect(DAILY_GAMES_COMPETITIONS).toHaveLength(12);
    expect(
      DAILY_GAMES_COMPETITIONS.some(
        (competition) => competition.id === 'bra.copa_do_brazil',
      ),
    ).toBe(true);
  });

  it.each(['abc', '2026-99-99', '01-09-2026'])(
    'rejeita date invalida: %s',
    async (date) => {
      await expect(service.findDailyGames(date)).rejects.toThrow(
        BadRequestException,
      );
      expect(getScoreboard).not.toHaveBeenCalled();
    },
  );

  it('consulta D-1, D e D+1 separadamente, consolida, deduplica e filtra pelo dia local', async () => {
    getScoreboard.mockImplementation((_league: string, date: string) => {
      if (date === '20260831') {
        return Promise.resolve(
          scoreboard([
            createEvent({
              date: '2026-09-01T03:30Z',
              id: '401860307',
            }),
          ]),
        );
      }

      if (date === '20260901') {
        return Promise.resolve(
          scoreboard([
            createEvent({
              date: '2026-09-01T22:30Z',
              id: '401860308',
              statusName: 'STATUS_HALFTIME',
            }),
          ]),
        );
      }

      return Promise.resolve(
        scoreboard([
          createEvent({
            date: '2026-09-01T22:30Z',
            id: '401860308',
            statusName: 'STATUS_HALFTIME',
          }),
          createEvent({
            date: '2026-09-02T03:30Z',
            id: '401860309',
          }),
        ]),
      );
    });

    const response = await service.findDailyGames('2026-09-01', 'bra.2');

    expect(getScoreboard.mock.calls).toEqual([
      ['bra.2', '20260831'],
      ['bra.2', '20260901'],
      ['bra.2', '20260902'],
    ]);
    expect(
      getScoreboard.mock.calls.some(
        ([, date]: unknown[]) =>
          typeof date === 'string' && /^\d{8}-\d{8}$/.test(date),
      ),
    ).toBe(false);
    expect(response.date).toBe('2026-09-01');
    expect(response.timezone).toBe('America/Sao_Paulo');
    expect(response.competitions).toHaveLength(1);
    expect(response.competitions[0]).toMatchObject({
      id: 'bra.2',
      name: 'Brasileirão Série B',
      logo: 'https://example.com/league.png',
      games: [
        {
          id: 'espn:bra.2:401860307',
          kickoff: '2026-09-01T03:30:00.000Z',
          localDate: '2026-09-01',
          localTime: '00:30',
        },
        {
          id: 'espn:bra.2:401860308',
          kickoff: '2026-09-01T22:30:00.000Z',
          localDate: '2026-09-01',
          localTime: '19:30',
        },
      ],
    });
  });

  it('identifica mandante e visitante por homeAway sem depender da ordem do array', async () => {
    getScoreboard.mockImplementation((league: string) =>
      Promise.resolve(
        league === 'bra.2'
          ? scoreboard([
              createEvent({
                competitors: [
                  createCompetitor('away', {
                    id: '6270',
                    name: 'Juventude',
                    abbreviation: 'JUV',
                    score: '1',
                  }),
                  createCompetitor('home', {
                    id: '17333',
                    name: 'Londrina',
                    abbreviation: 'LON',
                    score: '2',
                  }),
                ],
              }),
            ])
          : emptyScoreboard(),
      ),
    );

    const [competition] = (await service.findDailyGames('2026-09-01'))
      .competitions;
    const [game] = competition.games;

    expect(game.homeTeam).toMatchObject({
      id: '17333',
      name: 'Londrina',
      abbreviation: 'LON',
    });
    expect(game.awayTeam).toMatchObject({
      id: '6270',
      name: 'Juventude',
      abbreviation: 'JUV',
    });
  });

  it('retorna null/null para SCHEDULED mesmo quando a ESPN envia score 0/0', async () => {
    getScoreboard.mockImplementation((league: string) =>
      Promise.resolve(
        league === 'bra.2'
          ? scoreboard([
              createEvent({
                competitors: [
                  createCompetitor('home', { score: '0' }),
                  createCompetitor('away', { score: '0' }),
                ],
              }),
            ])
          : emptyScoreboard(),
      ),
    );

    const [game] = (await service.findDailyGames('2026-09-01')).competitions[0]
      .games;

    expect(game.score).toEqual({
      home: null,
      away: null,
    });
  });

  it.each([
    [
      'LIVE em 0 x 0',
      'STATUS_FIRST_HALF',
      'in',
      false,
      false,
      1,
      300,
      "5'",
      0,
      0,
    ],
    [
      'HALFTIME em 0 x 0',
      'STATUS_HALFTIME',
      'in',
      false,
      false,
      1,
      2700,
      'HT',
      0,
      0,
    ],
    [
      'FINAL em 0 x 0',
      'STATUS_FULL_TIME',
      'post',
      true,
      false,
      2,
      5400,
      'FT',
      0,
      0,
    ],
    [
      'FINAL_PENALTIES em 0 x 0',
      'STATUS_FINAL_PEN',
      'post',
      true,
      false,
      2,
      5400,
      'FT-Pens',
      0,
      0,
    ],
    [
      'SUSPENDED apos inicio',
      'STATUS_DELAYED',
      'in',
      false,
      true,
      1,
      1200,
      "20'",
      0,
      0,
    ],
    [
      'SUSPENDED antes do inicio',
      'STATUS_DELAYED',
      'pre',
      false,
      true,
      0,
      0,
      'Delay',
      null,
      null,
    ],
    [
      'POSTPONED antes do inicio',
      'STATUS_POSTPONED',
      'post',
      false,
      false,
      0,
      0,
      'Postponed',
      null,
      null,
    ],
    [
      'CANCELED antes do inicio',
      'STATUS_CANCELED',
      'post',
      false,
      false,
      0,
      0,
      'Canceled',
      null,
      null,
    ],
  ])(
    'normaliza score para %s',
    async (
      _caseName,
      statusName,
      state,
      completed,
      wasSuspended,
      period,
      clock,
      displayClock,
      expectedHomeScore,
      expectedAwayScore,
    ) => {
      getScoreboard.mockImplementation((league: string) =>
        Promise.resolve(
          league === 'bra.2'
            ? scoreboard([
                createEvent({
                  clock,
                  completed,
                  displayClock,
                  period,
                  state,
                  statusName,
                  wasSuspended,
                }),
              ])
            : emptyScoreboard(),
        ),
      );

      const [game] = (await service.findDailyGames('2026-09-01'))
        .competitions[0].games;

      expect(game.score).toEqual({
        home: expectedHomeScore,
        away: expectedAwayScore,
      });
    },
  );

  it('preserva o placar de pênaltis associado por team ID', async () => {
    getScoreboard.mockImplementation((league: string) =>
      Promise.resolve(
        league === 'bra.2'
          ? scoreboard([
              createEvent({
                completed: true,
                state: 'post',
                statusName: 'STATUS_FINAL_PEN',
                competitors: [
                  createCompetitor('away', {
                    id: 'away-team',
                    name: 'Visitante',
                    score: '2',
                    shootoutScore: 5,
                  }),
                  createCompetitor('home', {
                    id: 'home-team',
                    name: 'Mandante',
                    score: '3',
                    shootoutScore: 4,
                  }),
                ],
              }),
            ])
          : emptyScoreboard(),
      ),
    );

    const [game] = (await service.findDailyGames('2026-09-01')).competitions[0]
      .games;

    expect(game.homeTeam.id).toBe('home-team');
    expect(game.awayTeam.id).toBe('away-team');
    expect(game.shootoutScore).toEqual({ home: 4, away: 5 });
  });

  it('não inventa placar quando FINAL_PENALTIES não traz shootoutScore', async () => {
    getScoreboard.mockImplementation((league: string) =>
      Promise.resolve(
        league === 'bra.2'
          ? scoreboard([
              createEvent({
                completed: true,
                state: 'post',
                statusName: 'STATUS_FINAL_PEN',
              }),
            ])
          : emptyScoreboard(),
      ),
    );

    const [game] = (await service.findDailyGames('2026-09-01')).competitions[0]
      .games;

    expect(game.shootoutScore).toBeNull();
  });

  it.each([
    ['STATUS_SCHEDULED', 'pre', false, 'SCHEDULED', 'Pré-jogo'],
    ['STATUS_FIRST_HALF', 'in', false, 'LIVE', 'Ao vivo'],
    ['STATUS_HALFTIME', 'in', false, 'HALFTIME', 'Intervalo'],
    ['STATUS_FULL_TIME', 'post', true, 'FINAL', 'Encerrado'],
    [
      'STATUS_FINAL_PEN',
      'post',
      true,
      'FINAL_PENALTIES',
      'Encerrado nos pênaltis',
    ],
    ['STATUS_POSTPONED', 'post', false, 'POSTPONED', 'Adiado'],
  ])(
    'mapeia status ESPN %s para %s',
    async (statusName, state, completed, expectedStatus, expectedLabel) => {
      getScoreboard.mockImplementation((league: string) =>
        Promise.resolve(
          league === 'bra.2'
            ? scoreboard([
                createEvent({
                  statusName,
                  state,
                  completed,
                }),
              ])
            : emptyScoreboard(),
        ),
      );

      const [game] = (await service.findDailyGames('2026-09-01'))
        .competitions[0].games;

      expect(game.status).toBe(expectedStatus);
      expect(game.statusLabel).toBe(expectedLabel);
    },
  );

  it('mapeia jogo suspenso por competitions[0].wasSuspended', async () => {
    getScoreboard.mockImplementation((league: string) =>
      Promise.resolve(
        league === 'bra.2'
          ? scoreboard([
              createEvent({
                wasSuspended: true,
              }),
            ])
          : emptyScoreboard(),
      ),
    );

    const [game] = (await service.findDailyGames('2026-09-01')).competitions[0]
      .games;

    expect(game.status).toBe('SUSPENDED');
    expect(game.statusLabel).toBe('Suspenso');
  });

  it('nao inventa rodada de liga quando a ESPN fornece apenas a season anual', async () => {
    getScoreboard.mockImplementation((league: string) =>
      Promise.resolve(
        league === 'eng.1'
          ? scoreboard([
              createEvent({
                seasonSlug: '2025-26-english-premier-league',
              }),
            ])
          : emptyScoreboard(),
      ),
    );

    const [game] = (await service.findDailyGames('2026-09-01')).competitions[0]
      .games;

    expect(game.stage).toBeNull();
  });

  it('normaliza fase de liga a partir de events[].season.slug', async () => {
    getScoreboard.mockImplementation((league: string) =>
      Promise.resolve(
        league === 'uefa.champions'
          ? scoreboard([createEvent({ seasonSlug: 'league-phase' })])
          : emptyScoreboard(),
      ),
    );

    const [game] = (await service.findDailyGames('2026-09-01')).competitions[0]
      .games;

    expect(game.stage).toEqual({
      label: 'Fase de liga',
      number: null,
      type: 'LEAGUE_PHASE',
    });
  });

  it('normaliza fase mata-mata a partir de events[].season.slug', async () => {
    getScoreboard.mockImplementation((league: string) =>
      Promise.resolve(
        league === 'bra.copa_do_brazil'
          ? scoreboard([createEvent({ seasonSlug: 'quarterfinals' })])
          : emptyScoreboard(),
      ),
    );

    const [game] = (await service.findDailyGames('2026-09-01')).competitions[0]
      .games;

    expect(game.stage).toEqual({
      label: 'Quartas de final',
      number: null,
      type: 'KNOCKOUT',
    });
  });

  it('retorna stage null quando a ESPN nao fornece season.slug', async () => {
    getScoreboard.mockImplementation((league: string) =>
      Promise.resolve(
        league === 'bra.2' ? scoreboard([createEvent()]) : emptyScoreboard(),
      ),
    );

    const [game] = (await service.findDailyGames('2026-09-01')).competitions[0]
      .games;

    expect(game.stage).toBeNull();
  });

  it('retorna stage null para season.slug inesperado', async () => {
    const malformedEvent = {
      ...createEvent(),
      season: {
        slug: { value: 'quarterfinals' },
      },
    } as unknown as EspnScoreboardEvent;

    getScoreboard.mockImplementation((league: string) =>
      Promise.resolve(
        league === 'bra.copa_do_brazil'
          ? scoreboard([malformedEvent])
          : emptyScoreboard(),
      ),
    );

    const [game] = (await service.findDailyGames('2026-09-01')).competitions[0]
      .games;

    expect(game.stage).toBeNull();
  });

  it('preserva fases diferentes por jogo quando a mesma data as mistura', async () => {
    getScoreboard.mockImplementation((league: string) =>
      Promise.resolve(
        league === 'uefa.champions'
          ? scoreboard([
              createEvent({
                id: 'league-phase-game',
                seasonSlug: 'league-phase',
              }),
              createEvent({
                id: 'quarterfinal-game',
                seasonSlug: 'quarterfinals',
              }),
            ])
          : emptyScoreboard(),
      ),
    );

    const games = (await service.findDailyGames('2026-09-01')).competitions[0]
      .games;

    expect(games.map((game) => game.stage?.label)).toEqual([
      'Fase de liga',
      'Quartas de final',
    ]);
  });

  it('preserva os eventos validos quando uma das tres datas falha', async () => {
    getScoreboard.mockImplementation((_league: string, date: string) => {
      if (date === '20260901') {
        return Promise.reject(new Error('503'));
      }

      return Promise.resolve(
        scoreboard([
          createEvent({
            date:
              date === '20260831' ? '2026-09-01T03:30Z' : '2026-09-01T22:30Z',
            id: date,
          }),
        ]),
      );
    });

    const response = await service.findDailyGames('2026-09-01', 'bra.2');

    expect(response.meta).toMatchObject({
      requestedCompetitions: 1,
      successfulCompetitions: 1,
      failedCompetitions: 0,
    });
    expect(
      response.competitions[0].games.map((game) => game.sourceEventId),
    ).toEqual(['20260831', '20260902']);
  });

  it('mantem resposta parcial quando uma competicao falha', async () => {
    getScoreboard.mockImplementation((league: string) => {
      if (league === 'eng.1') {
        return Promise.reject(new Error('403'));
      }

      if (league === 'bra.2') {
        return Promise.resolve(scoreboard([createEvent()]));
      }

      return Promise.resolve(emptyScoreboard());
    });

    const response = await service.findDailyGames('2026-09-01');

    expect(response.meta).toMatchObject({
      requestedCompetitions: 12,
      successfulCompetitions: 11,
      failedCompetitions: 1,
    });
    expect(response.competitions).toHaveLength(1);
    expect(response.competitions[0].id).toBe('bra.2');
  });

  it('consulta somente a competicao solicitada sem alterar o modo padrao', async () => {
    getScoreboard.mockResolvedValue(scoreboard([createEvent()]));

    const response = await service.findDailyGames('2026-09-01', 'eng.1');

    expect(getScoreboard).toHaveBeenCalledTimes(3);
    expect(getScoreboard.mock.calls).toEqual([
      ['eng.1', '20260831'],
      ['eng.1', '20260901'],
      ['eng.1', '20260902'],
    ]);
    expect(response.meta).toMatchObject({
      requestedCompetitions: 1,
      successfulCompetitions: 1,
      failedCompetitions: 0,
    });
    expect(response.competitions).toHaveLength(1);
    expect(response.competitions[0]).toMatchObject({
      id: 'eng.1',
      games: [
        expect.objectContaining({
          sourceEventId: '401860308',
        }),
      ],
    });
  });

  it('usa cache por data e competicao', async () => {
    const firstResponse = await service.findDailyGames('2026-09-01', 'eng.1');
    const secondResponse = await service.findDailyGames('2026-09-01', 'eng.1');

    await service.findDailyGames('2026-09-01', 'bra.2');
    await service.findDailyGames('2026-09-02', 'eng.1');

    expect(secondResponse).toBe(firstResponse);
    expect(getScoreboard).toHaveBeenCalledTimes(9);
    expect(firstResponse.meta.cacheTtlSeconds).toBe(60);
  });
});

function emptyScoreboard() {
  return scoreboard([]);
}

function scoreboard(events: EspnScoreboardEvent[]) {
  return {
    leagues: [
      {
        id: '4007',
        name: 'Brazilian Serie B',
        slug: 'bra.2',
        logos: [
          {
            href: 'https://example.com/league.png',
            rel: ['full', 'default'],
          },
        ],
      },
    ],
    events,
  };
}

function createEvent(
  overrides: {
    clock?: number;
    completed?: boolean;
    competitors?: EspnScoreboardCompetitor[];
    date?: string;
    displayClock?: string;
    id?: string;
    period?: number;
    seasonSlug?: string;
    state?: string;
    statusName?: string;
    wasSuspended?: boolean;
  } = {},
): EspnScoreboardEvent {
  const status = {
    clock: overrides.clock ?? 2700,
    displayClock: overrides.displayClock ?? "45'+1'",
    period: overrides.period ?? 1,
    type: {
      completed: overrides.completed ?? false,
      description: 'Scheduled',
      detail: 'Scheduled',
      name: overrides.statusName ?? 'STATUS_SCHEDULED',
      shortDetail: 'Scheduled',
      state: overrides.state ?? 'pre',
    },
  };

  return {
    id: overrides.id ?? '401860308',
    date: overrides.date ?? '2026-09-01T22:30Z',
    season: overrides.seasonSlug
      ? {
          slug: overrides.seasonSlug,
          type: 13281,
          year: 2026,
        }
      : undefined,
    status,
    competitions: [
      {
        date: overrides.date ?? '2026-09-01T22:30Z',
        status,
        wasSuspended: overrides.wasSuspended,
        competitors: overrides.competitors ?? [
          createCompetitor('home', {
            id: '17333',
            name: 'Londrina',
            abbreviation: 'LON',
            score: '0',
          }),
          createCompetitor('away', {
            id: '6270',
            name: 'Juventude',
            abbreviation: 'JUV',
            score: '0',
          }),
        ],
      },
    ],
  };
}

function createCompetitor(
  homeAway: 'home' | 'away',
  overrides: {
    abbreviation?: string;
    id?: string;
    name?: string;
    score?: string;
    shootoutScore?: number | string;
  } = {},
) {
  const id = overrides.id ?? (homeAway === 'home' ? '17333' : '6270');
  const name =
    overrides.name ?? (homeAway === 'home' ? 'Londrina' : 'Juventude');

  return {
    homeAway,
    id,
    score: overrides.score,
    shootoutScore: overrides.shootoutScore,
    team: {
      abbreviation: overrides.abbreviation ?? name.slice(0, 3).toUpperCase(),
      displayName: name,
      id,
      logo: `https://example.com/${id}.png`,
    },
  };
}
