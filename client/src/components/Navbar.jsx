import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Moon, Sun, Zap } from 'lucide-react';
import useAuthStore from '../store/authStore.js';
import useAppStore from '../store/appStore.js';
import { useI18n } from '../i18n/useI18n.js';

export default function Navbar() {
  const navigate = useNavigate();
  const { t, locale } = useI18n();
  const { user, logout } = useAuthStore();
  const { environments, activeEnvironmentId, setActiveEnvironmentId, theme, toggleTheme, toggleLocale } = useAppStore();
  const [envMenuOpen, setEnvMenuOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const envMenuRef = useRef(null);
  const accountRef = useRef(null);

  useEffect(() => {
    if (!envMenuOpen && !accountOpen) return;

    const onPointerDown = (event) => {
      if (!envMenuRef.current?.contains(event.target)) setEnvMenuOpen(false);
      if (!accountRef.current?.contains(event.target)) setAccountOpen(false);
    };

    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        setEnvMenuOpen(false);
        setAccountOpen(false);
      }
    };

    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [envMenuOpen, accountOpen]);

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const activeEnvName = environments.find((env) => env.id === activeEnvironmentId)?.name || t('noEnvironment', 'No environment');
  const letter = String(user?.name || user?.email || '?').trim().charAt(0).toUpperCase() || '?';

  const selectEnvironment = (id) => {
    setActiveEnvironmentId(id);
    setEnvMenuOpen(false);
  };

  return (
    <nav className="navbar">
      <button
        type="button"
        className="navbar-brand"
        onClick={() => navigate('/')}
        aria-label={t('goToMain', 'Go to main')}
      >
        <span className="navbar-logo" aria-hidden>
          <Zap size={18} strokeWidth={1.75} />
        </span>
        <span>API Flow</span>
      </button>

      <div className="navbar-right">
        <div className="env-picker" ref={envMenuRef}>
          <button
            type="button"
            className={`env-picker-trigger ${envMenuOpen ? 'open' : ''}`}
            onClick={() => setEnvMenuOpen((v) => !v)}
            aria-haspopup="listbox"
            aria-expanded={envMenuOpen}
          >
            <span className="env-picker-label">{t('environment', 'Environment')}</span>
            <span className="env-picker-value">{activeEnvName}</span>
          </button>

          {envMenuOpen && (
            <div className="env-picker-menu open" role="listbox" aria-label="Select environment">
              <button
                type="button"
                className={`env-picker-item ${activeEnvironmentId == null ? 'active' : ''}`}
                onClick={() => selectEnvironment(null)}
                role="option"
                aria-selected={activeEnvironmentId == null}
              >
                <span>{t('noEnvironment', 'No environment')}</span>
              </button>
              {environments.map((env) => (
                <button
                  key={env.id}
                  type="button"
                  className={`env-picker-item ${activeEnvironmentId === env.id ? 'active' : ''}`}
                  onClick={() => selectEnvironment(env.id)}
                  role="option"
                  aria-selected={activeEnvironmentId === env.id}
                >
                  <span>{env.name}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <button
          type="button"
          className="icon-btn"
          onClick={toggleTheme}
          aria-label={t('toggleTheme', 'Toggle theme')}
        >
          {theme === 'dark' ? <Sun size={18} strokeWidth={1.75} /> : <Moon size={18} strokeWidth={1.75} />}
        </button>
        <button
          type="button"
          className="icon-btn lang-btn"
          onClick={toggleLocale}
          aria-label={t('toggleLanguage', 'Toggle language')}
        >
          {locale === 'ru' ? 'RU' : 'EN'}
        </button>
        {import.meta.env.DEV && (
          <button
            type="button"
            className="btn-user-dev"
            onClick={() => navigate('/profile')}
          >
            {user?.name || user?.email}
          </button>
        )}
        <div className="avatar-menu" ref={accountRef}>
          <button
            type="button"
            className="avatar-btn"
            aria-label={t('accountMenu', 'Account menu')}
            aria-expanded={accountOpen}
            onClick={() => setAccountOpen((open) => !open)}
          >
            {letter}
          </button>
          {accountOpen && (
            <div className="avatar-dropdown">
              <button
                type="button"
                onClick={() => {
                  setAccountOpen(false);
                  navigate('/profile');
                }}
              >
                {t('profileSettings', 'Profile settings')}
              </button>
              <button type="button" onClick={handleLogout}>{t('logout', 'Logout')}</button>
            </div>
          )}
        </div>
      </div>
    </nav>
  );
}
