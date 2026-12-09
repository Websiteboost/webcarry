/**
 * Lado navegador: pide al servidor que registre la orden de un pago ya confirmado.
 * La server key nunca pasa por aquí.
 */
import { fail, ok, type Result } from '../../types/result';

export interface PaidOrderContext {
  paypalOrderId: string;
  serviceId: string;
  region: 'EU' | 'US';
  description: string;
  discountCode: string | null;
  customerEmail: string;
  estimatedHours: number;
}

export interface RegisteredOrder {
  reference: string | null;
  duplicate: boolean;
}

export async function registerPaidOrder(context: PaidOrderContext): Promise<Result<RegisteredOrder>> {
  try {
    const res = await fetch('/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(context),
    });
    const body: unknown = await res.json().catch(() => null);
    const data = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
    if (res.ok && data.ok === true) {
      return ok({
        reference: typeof data.reference === 'string' ? data.reference : null,
        duplicate: data.duplicate === true,
      });
    }
    return fail(typeof data.error === 'string' ? data.error : 'REQUEST_FAILED');
  } catch (error) {
    console.error('[orders] registerPaidOrder failed', error);
    return fail('NETWORK_ERROR');
  }
}
