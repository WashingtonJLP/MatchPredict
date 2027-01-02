import { ServiceUnavailableException } from '@nestjs/common';

export class PixProviderNotConfiguredException extends ServiceUnavailableException {
  constructor() {
    super({
      code: 'PIX_PROVIDER_NOT_CONFIGURED',
      message: 'A integração PIX está incompleta. Nenhum QR Code foi criado.',
    });
  }
}
