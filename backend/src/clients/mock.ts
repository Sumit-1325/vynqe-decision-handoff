import { createHmac } from 'node:crypto';
import { z } from 'zod';
import type { DeliveryAdapter } from '../jobs/worker.js';
import type { Outcome } from '../repositories/dispatch.repository.js';

type Settings = {
  MOCK_ALIAS: string;
  MOCK_URL: string;
  MOCK_CREDENTIAL: string;
  MOCK_DEDUPLICATES: boolean;
  RETRY_DELAY_MS: number;
};
const receipt = z.object({ accepted: z.literal(true), receipt_id: z.uuid() });

export function retryDelay(base: number, attempt: number, header: string | null, now = Date.now()) {
  const delay = base * 2 ** (attempt - 1);
  if (!header) return delay;
  const wait = /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - now;
  return Number.isFinite(wait) && wait > 0 && wait < 8.64e15 - now ? Math.max(delay, wait) : delay;
}

export function mockDelivery(config: Settings): DeliveryAdapter {
  return async (claim, signal) => {
    if (claim.alias !== config.MOCK_ALIAS || claim.secretRef !== 'MOCK_CREDENTIAL') {
      return { status: 'HANDOFF_FAILED', errorClass: 'INVALID_DESTINATION' };
    }
    const body = JSON.stringify(claim.payload);
    const signature = createHmac('sha256', config.MOCK_CREDENTIAL)
      .update(claim.organizationId + '\n')
      .update(body)
      .digest('hex');

    function retry(errorClass: string, response?: Response): Outcome {
      const delay = retryDelay(
        config.RETRY_DELAY_MS,
        claim.attemptNo,
        response?.headers.get('retry-after') ?? null,
      );
      return {
        status: 'RETRY_SCHEDULED',
        errorClass,
        nextRunAt: new Date(Date.now() + delay),
        ...(response ? { httpStatus: response.status } : {}),
      };
    }

    try {
      const response = await fetch(config.MOCK_URL, {
        method: 'POST',
        signal,
        redirect: 'manual',
        body,
        headers: {
          'Content-Type': 'application/json',
          'X-Integration-Id': claim.organizationId,
          'X-Signature': signature,
          'Idempotency-Key': claim.actionId,
        },
      });
      const httpStatus = response.status;
      if (httpStatus === 202) {
        const ack = receipt.safeParse(await response.json().catch(() => null));
        if (!ack.success) return { status: 'UNKNOWN', httpStatus, errorClass: 'INVALID_RECEIPT' };
        return { status: 'HANDOFF_ACCEPTED', httpStatus, receiptId: ack.data.receipt_id };
      }
      await response.body?.cancel();
      if ([429, 500, 502, 503, 504].includes(httpStatus))
        return retry('HTTP_' + httpStatus, response);
      if (httpStatus === 408)
        return config.MOCK_DEDUPLICATES
          ? retry('UNCONFIRMED', response)
          : { status: 'UNKNOWN', httpStatus, errorClass: 'UNCONFIRMED' };
      if (httpStatus >= 300 && httpStatus !== 409)
        return { status: 'HANDOFF_FAILED', httpStatus, errorClass: 'HTTP_' + httpStatus };
      return { status: 'UNKNOWN', httpStatus, errorClass: 'UNEXPECTED_RESPONSE' };
    } catch (error) {
      const cause = error instanceof Error ? error.cause : null;
      if (
        cause &&
        typeof cause === 'object' &&
        'code' in cause &&
        ['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN'].includes(String(cause.code))
      )
        return retry('UNREACHABLE');
      return config.MOCK_DEDUPLICATES
        ? retry('UNCONFIRMED')
        : { status: 'UNKNOWN', errorClass: 'UNCONFIRMED' };
    }
  };
}
