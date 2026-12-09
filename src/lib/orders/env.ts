/**
 * Variables de entorno solo de servidor para el envío de pagos.
 * Nunca llevan prefijo PUBLIC_: no deben llegar al navegador.
 */
export function getPaymentEnv() {
  return {
    // Server key (sk_live_...) generada en el panel de Suportum
    serverKey: (import.meta.env.SERVER_PAYMENT_BACKEND || process.env.SERVER_PAYMENT_BACKEND || '').trim(),
    // Credenciales de PayPal para verificar el pago antes de registrar la orden
    paypalClientId: (import.meta.env.PUBLIC_PAYPAL_CLIENT_ID || process.env.PUBLIC_PAYPAL_CLIENT_ID || '').trim(),
    paypalClientSecret: (import.meta.env.PAYPAL_CLIENT_SECRET || process.env.PAYPAL_CLIENT_SECRET || '').trim(),
    // Live por defecto. Para pruebas: https://api-m.sandbox.paypal.com
    paypalApiBase: (import.meta.env.PAYPAL_API_BASE || process.env.PAYPAL_API_BASE || 'https://api-m.paypal.com').trim().replace(/\/+$/, ''),
  };
}

export const SUPORTUM_API_URL = 'https://chat.azanolabs.com';
