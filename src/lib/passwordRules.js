/** Validación de claves, idéntica en cambio de contraseña y recuperación. */
export function passwordValidationError(password, confirmation) {
  if (typeof password !== 'string' || password.length < 12)
    return 'La nueva contraseña debe contener al menos 12 caracteres.';
  if (password.length > 128)
    return 'La contraseña es demasiado larga (máximo 128 caracteres).';
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/[0-9]/.test(password))
    return 'Usa letras mayúsculas, minúsculas y al menos un número.';
  if (confirmation !== undefined && password !== confirmation)
    return 'Las dos contraseñas no coinciden.';
  return '';
}
