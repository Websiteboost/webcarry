/**
 * Verificación server-side de un pago de PayPal.
 * El cliente solo envía el id de la orden; el monto, la moneda y el correo
 * se leen directamente de PayPal para que no se puedan falsificar.
 */
import { fail, ok, type Result } from '../../types/result';
import { getPaymentEnv } from './env';

export interface VerifiedPayment {
  orderId: string;
  captureId: string;
  amount: number;
  currency: string;
  payerEmail: string;
  payerName: string | null;
}

export type PayPalVerifyError =
  | 'PAYPAL_NOT_CONFIGURED'
  | 'PAYPAL_UNAVAILABLE'
  | 'PAYPAL_ORDER_NOT_FOUND'
  | 'PAYMENT_NOT_COMPLETED'
  | 'PAYER_EMAIL_MISSING'
  | 'PAYMENT_DATA_INVALID';

type Json = Record<string, unknown>;

function asRecord(value: unknown): Json | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Json) : null;
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

async function readJson(res: Response): Promise<Json | null> {
  try {
    return asRecord(await res.json());
  } catch {
    return null;
  }
}

async function getAccessToken(): Promise<Result<string, PayPalVerifyError>> {
  const { paypalClientId, paypalClientSecret, paypalApiBase } = getPaymentEnv();
  if (!paypalClientId || !paypalClientSecret) return fail('PAYPAL_NOT_CONFIGURED');

  try {
    const basic = btoa(`${paypalClientId}:${paypalClientSecret}`);
    const res = await fetch(`${paypalApiBase}/v1/oauth2/token`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basic}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: 'grant_type=client_credentials',
    });
    const body = await readJson(res);
    const token = asString(body?.access_token);
    if (!res.ok || !token) {
      console.error('[orders] PayPal token request failed', res.status);
      return fail('PAYPAL_UNAVAILABLE');
    }
    return ok(token);
  } catch (error) {
    console.error('[orders] PayPal token request error', error);
    return fail('PAYPAL_UNAVAILABLE');
  }
}

export async function verifyPayPalPayment(paypalOrderId: string): Promise<Result<VerifiedPayment, PayPalVerifyError>> {
  const token = await getAccessToken();
  if (!token.ok) return token;

  const { paypalApiBase } = getPaymentEnv();
  let body: Json | null;
  let status: number;
  try {
    const res = await fetch(`${paypalApiBase}/v2/checkout/orders/${encodeURIComponent(paypalOrderId)}`, {
      headers: { Authorization: `Bearer ${token.value}`, Accept: 'application/json' },
    });
    status = res.status;
    body = await readJson(res);
  } catch (error) {
    console.error('[orders] PayPal order request error', error);
    return fail('PAYPAL_UNAVAILABLE');
  }

  if (status === 404) return fail('PAYPAL_ORDER_NOT_FOUND');
  if (status < 200 || status >= 300 || !body) {
    console.error('[orders] PayPal order request failed', status);
    return fail('PAYPAL_UNAVAILABLE');
  }

  if (body.status !== 'COMPLETED') return fail('PAYMENT_NOT_COMPLETED');

  const unit = asRecord(Array.isArray(body.purchase_units) ? body.purchase_units[0] : null);
  const payments = asRecord(unit?.payments);
  const capture = asRecord(Array.isArray(payments?.captures) ? payments.captures[0] : null);
  if (!capture || capture.status !== 'COMPLETED') return fail('PAYMENT_NOT_COMPLETED');

  const captureId = asString(capture.id);
  const amountInfo = asRecord(capture.amount);
  const amount = Number(amountInfo?.value);
  const currency = asString(amountInfo?.currency_code);
  if (!captureId || !currency || !Number.isFinite(amount) || amount <= 0) return fail('PAYMENT_DATA_INVALID');

  const payer = asRecord(body.payer);
  const payerEmail = asString(payer?.email_address);
  if (!payerEmail) return fail('PAYER_EMAIL_MISSING');

  const name = asRecord(payer?.name);
  const fullName = [asString(name?.given_name), asString(name?.surname)].filter(Boolean).join(' ');

  return ok({
    orderId: paypalOrderId,
    captureId,
    amount,
    currency: currency.toUpperCase(),
    payerEmail,
    payerName: fullName || null,
  });
}
