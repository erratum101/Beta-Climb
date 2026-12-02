export const endpoints = {
  login: '/api/auth/login',
  register: '/api/auth/register',
  profiles: '/api/profiles',
  profile: (id: string) => `/api/profiles/${encodeURIComponent(id)}`,
  attempts: '/api/attempts',
  attempt: (id: string) => `/api/attempts/${encodeURIComponent(id)}`,
} as const
