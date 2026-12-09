import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import type { App } from 'supertest/types';
import { HealthController } from '../src/app.module';

describe('HealthController (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      controllers: [HealthController],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api/v1');
    await app.init();
  });

  it('answers the liveness probe without connecting to external services', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/healthz')
      .expect(200, { status: 'ok' });
  });

  afterAll(async () => {
    await app?.close();
  });
});
