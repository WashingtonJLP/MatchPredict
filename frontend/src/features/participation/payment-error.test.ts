import assert from "node:assert/strict";
import test from "node:test";
import { AxiosError, AxiosHeaders, type AxiosResponse } from "axios";

import { getApiErrorMessage } from "../../lib/api-error.ts";

test("preserva os acentos da mensagem PIX recebida da API", () => {
  const config = { headers: new AxiosHeaders() };
  const response: AxiosResponse = {
    data: {
      code: "PIX_PROVIDER_NOT_CONFIGURED",
      message: "A integração PIX está incompleta. Nenhum QR Code foi criado.",
    },
    status: 503,
    statusText: "Service Unavailable",
    headers: {},
    config,
  };
  const error = new AxiosError(
    "Falha da API",
    undefined,
    config,
    undefined,
    response,
  );

  assert.equal(
    getApiErrorMessage(error, "Não foi possível criar o PIX."),
    "A integração PIX está incompleta. Nenhum QR Code foi criado.",
  );
});
