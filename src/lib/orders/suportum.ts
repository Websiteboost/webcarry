/**
 * Cliente server-to-server de órdenes de Suportum.
 * POST /api/v1/integrations/orders con la server key (Authorization: Bearer sk_live_...).
 * Nunca debe ejecutarse en el navegador: el backend rechaza cualquier petición con Origin.
 */
import { fail, ok, type Result } from '../../types/result';
import { getPaymentEnv, SUPORTUM_API_URL } from './env';

export interface SuportumOrderInput {
  type: string;
  title: string;
  external_order_id?: string;
  customer: { email: string; name?: string };
  payment: { id: string; status: 'paid'; amount: number; currency: string; provider?: string };
  items?: Array<{ sku?: string; name: string; quantity: number; unit_amount: number }>;
  notes?: string;
  /** ISO 8601 (UTC). El backend acepta entre hace 1 día y 2 años a futuro */
  estimated_at?: string;
  extra_details?: Array<{ label: string; value: string }>;
}

export interface SuportumOrderResult {
  reference: string | null;
  duplicate: boolean;
  warnings: string[];
}

export type SuportumOrderError =
  | 'BACKEND_NOT_CONFIGURED'
  | 'BACKEND_UNAUTHORIZED'
  | 'BACKEND_REJECTED'
  | 'BACKEND_RATE_LIMITED'
  | 'BACKEND_UNAVAILABLE';

const MAX_ATTEMPTS = 3;
const RETRY_DELAYS_MS = [400, 1200];

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

type Attempt =
  | { kind: 'done'; result: Result<SuportumOrderResult, SuportumOrderError> }
  | { kind: 'retry' };

async function attemptOnce(input: SuportumOrderInput, idempotencyKey: string, serverKey: string): Promise<Attempt> {
  let res: Response;
  try {
    res = await fetch(`${SUPORTUM_API_URL}/api/v1/integrations/orders`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${serverKey}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify(input),
    });
  } catch (error) {
    console.error('[orders] Suportum request error', error);
    return { kind: 'retry' };
  }

  // Un proxy 502/504 puede devolver HTML: se decide por status antes de leer el body
  if (res.status >= 500) {
    console.error('[orders] Suportum server error', res.status);
    return { kind: 'retry' };
  }

  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  const record = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
  const errorInfo = record.error as Record<string, unknown> | undefined;
  const code = typeof errorInfo?.code === 'string' ? errorInfo.code : 'UNKNOWN';

  if (res.status === 200 || res.status === 201) {
    const order = (record.order ?? {}) as Record<string, unknown>;
    return {
      kind: 'done',
      result: ok({
        reference: typeof order.reference === 'string' ? order.reference : null,
        duplicate: record.duplicate === true,
        warnings: Array.isArray(record.warnings) ? record.warnings.filter((w): w is string => typeof w === 'string') : [],
      }),
    };
  }

  console.error('[orders] Suportum rejected order', res.status, code);
  if (res.status === 401 || res.status === 403) return { kind: 'done', result: fail('BACKEND_UNAUTHORIZED') };
  if (res.status === 429) return { kind: 'done', result: fail('BACKEND_RATE_LIMITED') };
  return { kind: 'done', result: fail('BACKEND_REJECTED') };
}

export async function createSuportumOrder(
  input: SuportumOrderInput,
  idempotencyKey: string,
): Promise<Result<SuportumOrderResult, SuportumOrderError>> {
  const { serverKey } = getPaymentEnv();
  if (!serverKey) return fail('BACKEND_NOT_CONFIGURED');

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const outcome = await attemptOnce(input, idempotencyKey, serverKey);
    if (outcome.kind === 'done') return outcome.result;
    if (attempt < MAX_ATTEMPTS - 1) await wait(RETRY_DELAYS_MS[attempt]);
  }
  // Mismo body y misma Idempotency-Key: reintentar luego es seguro
  return fail('BACKEND_UNAVAILABLE');
}
