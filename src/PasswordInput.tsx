import {useState, type ComponentProps} from 'react';
import {Eye, EyeOff} from 'lucide-react';

/** Passwortfeld mit Auge rechts: Passwort kurz anzeigen und wieder verbergen. */
export default function PasswordInput(props: Omit<ComponentProps<'input'>, 'type'>) {
  const [visible, setVisible] = useState(false);
  const label = visible ? 'Passwort verbergen' : 'Passwort anzeigen';
  return (
    <span className="password-field">
      <input {...props} type={visible ? 'text' : 'password'} autoCapitalize="none" spellCheck={false} />
      <button type="button" className="password-eye" aria-label={label} title={label} onClick={() => setVisible(v => !v)}>
        {visible ? <EyeOff size={20} aria-hidden="true" /> : <Eye size={20} aria-hidden="true" />}
      </button>
    </span>
  );
}
