// Base URL of the backend API. In dev, Vite proxies /api to the Express server (vite.config.js).
export const API_BASE = '/api'

// true = generated TEST data from mock.js (no backend needed); set VITE_USE_MOCK=true in .env
export const USE_MOCK = import.meta.env.VITE_USE_MOCK === 'true'

// Shown in the top bar until real sign-in exists.
export const USER_NAME = import.meta.env.VITE_USER_NAME || 'Alex K.'
