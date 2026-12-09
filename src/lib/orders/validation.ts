/** Validaciones compartidas entre el navegador y el servidor */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Correo válido y dentro del límite que acepta el backend de órdenes (254) */
export function isValidEmail(value: string): boolean {
  const email = value.trim();
  return email.length > 0 && email.length <= 254 && EMAIL_RE.test(email);
}
