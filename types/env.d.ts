declare global {
  namespace NodeJS {
    interface ProcessEnv {
      NEXT_PUBLIC_SARGO_API_URL: string
      NEXT_PUBLIC_POLVO_API_URL: string
      /** Server-only. Same value as polvo's SERVICE_API_KEY; needed to get a Polvo token. */
      POLVO_SERVICE_API_KEY?: string
      /**
       * Server-only. Signs the TOKEN_SARGO_OPTIONS user snapshot
       * (api/sargo/cookies.ts). Any long random string, e.g.
       * `openssl rand -base64 48`. Unset: the snapshot is never trusted and
       * every request asks Sargo who the user is (slower, still safe).
       */
      SESSION_COOKIE_SECRET?: string
      NODE_ENV: 'development' | 'production' | 'test'
    }
  }
}

export {}
