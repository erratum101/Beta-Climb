export const endpoints = {
  profiles: '/api/profiles',
  profile: (id: string) => `/api/profiles/${encodeURIComponent(id)}`,
  attempts: '/api/attempts',
  attempt: (id: string) => `/api/attempts/${encodeURIComponent(id)}`,
  authGoogle: '/api/auth/google',
  authApple: '/api/auth/apple',
  authLink: '/api/auth/link',
} as const
