// Базовый axios-клиент
// Автоматически добавляет JWT-токен в каждый запрос и обрабатывает 401
import axios from 'axios';

const api = axios.create({
  baseURL: '/api',
});

// Перед каждым запросом берём токен из localStorage и вставляем в заголовок
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// 401 на защищённом запросе значит, что сессия недействительна.
// Ошибка входа и неверный текущий пароль сюда не попадают: логин остаётся на форме,
// а смена пароля отвечает 400, чтобы не сбрасывать уже выданную сессию.
api.interceptors.response.use(
  (res) => res,
  (err) => {
    const url = String(err.config?.url || '');
    const isAuthAttempt = url.includes('/auth/login') || url.includes('/auth/register');
    if (err.response?.status === 401 && !isAuthAttempt && window.location.pathname !== '/login') {
      localStorage.removeItem('token');
      window.location.href = '/login';
    }
    return Promise.reject(err);
  }
);

export default api;
