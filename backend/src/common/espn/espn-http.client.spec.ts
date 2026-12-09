import type { HttpService } from '@nestjs/axios';
import { ConfigService } from '@nestjs/config';
import { of } from 'rxjs';
import { EspnHttpClient } from './espn-http.client';

describe('EspnHttpClient outbound policy', () => {
  const get = jest.fn();
  const client = new EspnHttpClient(
    { get } as unknown as HttpService,
    new ConfigService(),
  );

  beforeEach(() => get.mockReset());

  it('limits references to the configured ESPN origin and disables redirects', async () => {
    get.mockReturnValue(of({ data: { ok: true } }));
    await expect(
      client.getRef('http://sports.core.api.espn.com/v2/sports'),
    ).resolves.toEqual({ ok: true });
    expect(get).toHaveBeenCalledWith(
      'https://sports.core.api.espn.com/v2/sports',
      expect.objectContaining({ maxRedirects: 0 }),
    );
  });

  it('rejects references to a different destination before contacting it', async () => {
    await expect(
      client.getRef('https://unrelated.example/test'),
    ).rejects.toThrow('Referência ESPN inválida.');
    expect(get).not.toHaveBeenCalled();
  });
});
