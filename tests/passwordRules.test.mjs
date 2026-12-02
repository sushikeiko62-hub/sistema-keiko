import test from 'node:test';
import assert from 'node:assert/strict';
import { passwordValidationError } from '../src/lib/passwordRules.js';

test('rechaza claves cortas', () => {
  assert.match(passwordValidationError('Abc123'), /12 caracteres/);
});
test('requiere combinación de letras y números', () => {
  assert.match(passwordValidationError('contraseñalargasinmayusculas1'), /mayúsculas/);
  assert.match(passwordValidationError('CONTRASEÑALARGA123'), /minúsculas/);
  assert.match(passwordValidationError('Abcdefghijklmnop'), /número/);
});
test('comprueba confirmación y límite máximo', () => {
  assert.match(passwordValidationError('NuevaClaveSegura2026!', 'DistintaClave2026!'), /no coinciden/);
  assert.match(passwordValidationError('A1b' + 'x'.repeat(130)), /demasiado larga/);
});
test('acepta clave suficientemente sólida', () => {
  assert.equal(passwordValidationError('NuevaClaveSegura2026!', 'NuevaClaveSegura2026!'), '');
});
