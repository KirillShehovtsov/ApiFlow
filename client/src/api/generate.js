import api from './client.js';

export const generateBody = (data) => api.post('/generate-body', data);
