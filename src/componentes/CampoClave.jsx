import { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';

/** Campo reutilizable: el ojo cambia únicamente la visibilidad en pantalla. */
export default function CampoClave({ value, onChange, autoComplete = 'current-password', required = false, disabled = false, id, name, placeholder, minLength, maxLength }) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="password-field">
      <input
        id={id}
        name={name}
        type={visible ? 'text' : 'password'}
        value={value}
        onChange={onChange}
        autoComplete={autoComplete}
        required={required}
        disabled={disabled}
        placeholder={placeholder}
        minLength={minLength}
        maxLength={maxLength}
      />
      <button
        type="button"
        className="password-visibility"
        onClick={() => setVisible(v => !v)}
        aria-label={visible ? 'Ocultar contraseña' : 'Mostrar contraseña'}
        title={visible ? 'Ocultar contraseña' : 'Mostrar contraseña'}
        aria-pressed={visible}
        disabled={disabled}
      >
        {visible ? <EyeOff size={20} aria-hidden="true" /> : <Eye size={20} aria-hidden="true" />}
      </button>
    </div>
  );
}
