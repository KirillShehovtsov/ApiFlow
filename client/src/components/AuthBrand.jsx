import { Zap } from 'lucide-react';

// Компактный знак над формой входа / регистрации
export default function AuthBrand() {
  return (
    <div className="auth-brand" aria-hidden="true">
      <span className="auth-logo">
        <Zap size={22} strokeWidth={1.75} />
      </span>
    </div>
  );
}
