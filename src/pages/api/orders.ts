import type { APIRoute } from 'astro';
import { sql } from '../../lib/db';
import { verifyPayPalPayment } from '../../lib/orders/paypal';
import { createSuportumOrder, type SuportumOrderInput } from '../../lib/orders/suportum';
import { isValidEmail } from '../../lib/orders/validation';

export const prerender = false;

const PAYPAL_ORDER_ID_RE = /^[A-Za-z0-9_-]{5,64}$/;
const SERVICE_ID_RE = /^[A-Za-z0-9_-]{1,100}$/;
const DISCOUNT_CODE_RE = /^[A-Z0-9_-]{1,50}$/;
const MAX_BODY_CHARS = 4000;
const MAX_ESTIMATED_HOURS = 8760; // 1 año, dentro del máximo de 2 años del backend

function json(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

function text(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

/**
 * Registra en Suportum una orden por un pago de PayPal ya confirmado.
 * El navegador solo manda el id de la orden de PayPal: el monto, la moneda y el
 * correo se verifican con PayPal antes de enviar nada al backend de órdenes.
 */
export const POST: APIRoute = async ({ request }) => {
  const raw = await request.text();
  if (raw.length > MAX_BODY_CHARS) return json(413, { ok: false, error: 'PAYLOAD_TOO_LARGE' });

  let payload: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === 'object' && parsed !== null) payload = parsed as Record<string, unknown>;
  } catch {
    return json(400, { ok: false, error: 'INVALID_JSON' });
  }

  const paypalOrderId = text(payload.paypalOrderId, 64);
  const serviceId = text(payload.serviceId, 100);
  const region = payload.region === 'EU' || payload.region === 'US' ? payload.region : null;
  const description = text(payload.description, 2000);
  const discountCode = text(payload.discountCode, 50).toUpperCase();
  const typedEmail = text(payload.customerEmail, 254).toLowerCase();
  const estimatedHours = Number(payload.estimatedHours);

  if (!PAYPAL_ORDER_ID_RE.test(paypalOrderId) || !SERVICE_ID_RE.test(serviceId) || !region) {
    return json(400, { ok: false, error: 'INVALID_REQUEST' });
  }

  // 1) El pago debe estar realmente completado en PayPal
  const payment = await verifyPayPalPayment(paypalOrderId);
  if (!payment.ok) {
    const status = payment.error === 'PAYPAL_ORDER_NOT_FOUND' ? 404
      : payment.error === 'PAYMENT_NOT_COMPLETED' ? 402
      : payment.error === 'PAYPAL_NOT_CONFIGURED' ? 503
      : 502;
    return json(status, { ok: false, error: payment.error });
  }

  // 2) Datos del servicio desde la DB (no se confía en el título que mande el navegador)
  let title = serviceId;
  let category = 'boosting';
  try {
    const rows = await sql`SELECT title, category_id FROM services WHERE id = ${serviceId} LIMIT 1`;
    if (rows.length === 0) return json(404, { ok: false, error: 'SERVICE_NOT_FOUND' });
    title = String(rows[0].title ?? serviceId);
    category = String(rows[0].category_id ?? category);
  } catch (error) {
    console.error('[orders] service lookup failed', error);
    return json(500, { ok: false, error: 'SERVICE_LOOKUP_FAILED' });
  }

  const { value: paid } = payment;
  // El correo que escribió el comprador (el de su cuenta de chat) es el que sirve para reclamar la orden.
  // Si no llegó o es inválido, se usa el verificado por PayPal para no perder la orden de un pago ya cobrado.
  const customerEmail = isValidEmail(typedEmail) ? typedEmail : paid.payerEmail.toLowerCase();

  const extra: Array<{ label: string; value: string }> = [
    { label: 'Region', value: region },
    { label: 'PayPal order', value: paid.orderId },
  ];
  if (customerEmail !== paid.payerEmail.toLowerCase()) {
    extra.push({ label: 'PayPal email', value: paid.payerEmail.slice(0, 500) });
  }
  if (DISCOUNT_CODE_RE.test(discountCode)) extra.push({ label: 'Discount code', value: discountCode });

  const order: SuportumOrderInput = {
    type: category.slice(0, 100),
    title: title.slice(0, 200),
    external_order_id: paid.orderId,
    customer: { email: customerEmail, ...(paid.payerName ? { name: paid.payerName.slice(0, 120) } : {}) },
    payment: { id: paid.captureId, status: 'paid', amount: paid.amount, currency: paid.currency, provider: 'paypal' },
    items: [{ sku: serviceId.slice(0, 80), name: title.slice(0, 200), quantity: 1, unit_amount: paid.amount }],
    ...(description ? { notes: description } : {}),
    ...(Number.isFinite(estimatedHours) && estimatedHours > 0 && estimatedHours <= MAX_ESTIMATED_HOURS
      ? { estimated_at: new Date(Date.now() + estimatedHours * 3_600_000).toISOString() }
      : {}),
    extra_details: extra,
  };

  // 3) Registrar la orden. La Idempotency-Key evita duplicados si el navegador reintenta
  const created = await createSuportumOrder(order, `paypal-${paid.orderId}`);
  if (!created.ok) {
    console.error('[orders] could not register paid order', paid.orderId, created.error);
    return json(502, { ok: false, error: created.error, paypalOrderId: paid.orderId });
  }

  return json(200, { ok: true, reference: created.value.reference, duplicate: created.value.duplicate });
};
