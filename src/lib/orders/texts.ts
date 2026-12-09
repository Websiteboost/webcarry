/**
 * Textos del flujo de pago y registro de la orden (correo del comprador y avisos).
 * Viven en el front, en inglés y español. Se entregan junto a uiTexts según el idioma.
 */
import type { Locale } from '../i18n';

export interface OrderTexts {
  emailLabel: string;
  emailPlaceholder: string;
  emailInvalid: string;
  paymentSuccess: string;
  orderRegisterFailed: string;
  orderIdLabel: string;
  orderReferenceLabel: string;
  amountLabel: string;
}

const ORDER_TEXTS: Record<Locale, OrderTexts> = {
  en: {
    emailLabel: 'Email',
    emailPlaceholder: 'you@email.com',
    emailInvalid: 'Enter a valid email. We use it to link your order.',
    paymentSuccess: 'Payment successful!',
    orderRegisterFailed:
      'Payment received, but we could not register your order automatically. Contact support and share this Order ID.',
    orderIdLabel: 'Order ID',
    orderReferenceLabel: 'Order reference',
    amountLabel: 'Amount',
  },
  es: {
    emailLabel: 'Correo electrónico',
    emailPlaceholder: 'tu@correo.com',
    emailInvalid: 'Ingresa un correo válido. Lo usamos para vincular tu orden.',
    paymentSuccess: '¡Pago exitoso!',
    orderRegisterFailed:
      'Pago recibido, pero no pudimos registrar tu orden automáticamente. Contacta a soporte y comparte este Order ID.',
    orderIdLabel: 'Order ID',
    orderReferenceLabel: 'Referencia de la orden',
    amountLabel: 'Monto',
  },
};

export function getOrderTexts(locale: Locale): OrderTexts {
  return ORDER_TEXTS[locale];
}
