import type {
  MapConfig,
  MapDefaults,
  MapLocationConfig,
  MapInteractionConfig,
  MapUIConfig,
  MapUserMarkerConfig,
  MapMarkersConfig,
  MapClustersConfig,
  MapboxStylesConfig,
  Coordinates,
} from '@/types/map'
import { DEFAULT_UNITS } from '@/constants/units'

export const CONFIG = {
  // Single source of truth is package.json — bump `version` there only.
  // next.config.ts passes it in: importing the file here would ship all of it,
  // dependency list included, to the browser.
  version: process.env.NEXT_PUBLIC_APP_VERSION || '',
  defaultTheme: 'system',
  api: {
    urls: {
      sargo: process.env.NEXT_PUBLIC_SARGO_API_URL || '',
      polvo: process.env.NEXT_PUBLIC_POLVO_API_URL || '',
    },
    endpoints: {
      sargo: {
        auth: {
          login: '/api/auth/local',
          changePassword: '/api/auth/change-password',
        },
        user: {
          me: '/api/users/me',
          update: '/api/user/me',
        },
        spots: {
          list: '/api/spots',
          searchIndex: '/api/spots/search-index',
        },
        camObserver: {
          observations: '/api/calibration/observations',
        },
      },
      polvo: {
        auth: {
          token: '/api/auth/token',
        },
        forecast: {
          get: (lat: number, lon: number) => `/api/forecast/${lat}/${lon}`,
          now: '/api/forecast/now',
        },
        webcam: {
          extract: '/api/webcam',
          health: '/api/webcam/health',
          healthRun: '/api/webcam/health/run',
        },
      },
      // This app's own GET routes (app/api/*), called from the browser via
      // lib/appApi.ts. Reads go here rather than through Server Actions,
      // which the client dispatches one at a time and can't abort.
      app: {
        spotPanel: (id: number) => `/api/spot-panel/${id}`,
        spot: (id: number) => `/api/spot/${id}`,
        spotSearch: '/api/spot-search',
        forecast: '/api/forecast',
        now: '/api/now',
        webcamUrl: '/api/webcam-url',
      },
    },
    tokens: {
      sargo: {
        key: 'TOKEN_SARGO',
        options: {
          httpOnly: true,
          secure: process.env.NODE_ENV === 'production',
          sameSite: 'lax' as const,
          path: '/',
          maxAge: 30 * 24 * 60 * 60, // 30 days - matches JWT expiration
        },
      },
      sargoOptions: {
        key: 'TOKEN_SARGO_OPTIONS',
        options: {
          httpOnly: true,
          secure: process.env.NODE_ENV === 'production',
          sameSite: 'lax' as const,
          path: '/',
          maxAge: 30 * 60, // 30 minutes - increased from 5 minutes to prevent edge function issues
        },
      },
      polvo: {
        cacheDuration: 15 * 60, // 15 minutes in seconds
      },
      geolocation: {
        token: 'USER_LOCATION',
        maxAge: 5 * 60 * 1000, // 5 minutes in milliseconds
      },
    },
  },
  settings: {
    // Unit defaults live in the units single-source module
    // (`constants/units`) so they can't drift from the settings UI,
    // the forecast display, or the user settings types.
    default: {
      units: DEFAULT_UNITS,
    },
  },
  webcam: {
    afk_timer: 5 * 60 * 1000, // 5 minutes — pause stream after this much inactivity
    proxyTimeoutMs: 30_000, // /api/proxy upstream-fetch deadline
  },
  // Webcam multiviews. Like favorites they live in user settings, which are also
  // mirrored into the TOKEN_SARGO_OPTIONS cookie — browsers silently drop a
  // cookie over 4 KB, so these limits are what keeps it writable. Sargo
  // validates the same numbers (users-permissions/strapi-server.js).
  multiviews: {
    maxMultiviews: 8,
    maxCams: 8,
    nameMaxLength: 24,
  },
  forecast: {
    initialVisibleDays: 2, // <Forecast> reveals N days, infinite-scrolls more
  },
  search: {
    index: {
      // v7: index entries carry `webcam.website_url` alongside `url`, and a
      // webcam with neither is now emitted as null. Bumped because the
      // `version` signature only tracks CONTENT changes — a payload whose
      // SHAPE changed would otherwise be served from localStorage until some
      // unrelated spot happened to be edited. Also busts the CDN copy, since
      // the key is sent as the `?v=` cache-buster.
      storageKey: 'spot-search-index-v7',
      // Serve the cached index instantly, but revalidate against the backend
      // `version` once it's older than this (and on tab focus). Short, since
      // revalidation is cheap and only rebuilds when the catalog changed.
      ttlMs: 5 * 60 * 1000, // 5 minutes
      preloadIdleTimeoutMs: 2000,
      preloadFallbackDelayMs: 500,
    },
    fallback: {
      debounceMs: 300,
    },
    maxResults: 12,
  },
  map: {
    defaults: {
      center: [-9.356267, 39.368892] as Coordinates, // Portugal
      zoom: 11,
      minZoom: 4,
    } satisfies MapDefaults,
    // The spot cards under the map: the spots in view, topped up with the
    // nearest ones outside it (to the map's centre) to at least minCards,
    // the most a row holds on the widest screens, so the row stays full.
    // Only spots within fillRadiusKm of the centre top it up, so the open
    // ocean doesn't fill it from another continent.
    spotCards: {
      minCards: 7,
      fillRadiusKm: 300,
    },
    location: {
      maxRetries: 3,
      retryDelays: [3000, 3000, 3000], // ms - equal delays for consistent retry timing
      alreadyAtLocationThreshold: 100, // meters
      pollIntervalMs: 30 * 1000, // re-fetch a fresh fix this often while the tab is visible
      // After this many consecutive poll failures we enter "limp mode": the
      // locate button goes red and polling slows to the degraded interval while
      // it keeps trying to recover.
      pollFailureLimpThreshold: 5,
      pollIntervalDegradedMs: 60 * 1000,
      // While degraded, stop polling after this many failed recovery attempts so
      // a device that can't re-acquire doesn't retry forever. The button stays
      // red; a manual locate or a tab refocus re-arms a fresh batch of attempts.
      pollDegradedRecoveryAttempts: 5,
      timeouts: {
        standard: 10000, // ms - standard location request timeout
        maxAge: {
          standard: 300000, // ms - 5 minutes
          // "Fresh" requests (locate button, poll) bypass our own cache but may
          // still reuse a recent OS fix — far faster than a cold acquisition and
          // avoids timing out when GPS is warm. 0 here would force a full re-fix.
          fresh: 30000, // ms - 30 seconds
        },
      },
    } satisfies MapLocationConfig,
    interaction: {
      debounce: {
        mapMovement: 500,
      },
      dragPan: {
        linearity: 0.32,
        maxSpeed: 1700,
        deceleration: 1750,
      },
      touchZoom: {
        stopInertiaOnRelease: true,
      },
      scrollZoom: {
        // ~2.5× Mapbox default — trackpad scroll/pinch felt sluggish vs Google Maps.
        trackpadZoomRate: 1 / 40,
        wheelZoomRate: 1 / 350,
      },
    } satisfies MapInteractionConfig,
    ui: {
      loadingText: 'Scanning...',
    } satisfies MapUIConfig,
    // Retries placing the blue dot while the map style loads (useUserLocationDot).
    userMarker: {
      maxRetries: 10, // ~5s of attempts at retryDelayMs each
      retryDelayMs: 500,
    } satisfies MapUserMarkerConfig,
    markers: {
      size: 50,
    } satisfies MapMarkersConfig,
    clusters: {
      minPoints: 2,
      radius: 40,
      sizeRatio: 1.5,
      textSize: 16,
    } satisfies MapClustersConfig,
  } satisfies MapConfig,
  mapbox: {
    styles: {
      light: 'mapbox://styles/mayack/cmchapi2w007h01sba9v1edwl',
      dark: 'mapbox://styles/mayack/cm7a9jq2x002i01s87y377mrx',
      satelliteLight: 'mapbox://styles/mayack/cmrag6smr000b01qz2j00as4h',
      satelliteDark: 'mapbox://styles/mayack/cmragild3000a01r59dmg81ih',
    } satisfies MapboxStylesConfig,
    /**
     * The sea alone (OpenStreetMap's water polygons: no lakes or rivers), as
     * vector tiles with a `sea` layer: a mapbox:// tileset, or a
     * {z}/{x}/{y} URL. The swell fill is drawn on it. Built and uploaded by
     * scripts/build-sea-tiles.sh and scripts/upload-sea-tiles.mjs;
     * NEXT_PUBLIC_SEA_TILES overrides it (e.g. a local tile server).
     */
    seaTiles: process.env.NEXT_PUBLIC_SEA_TILES || 'mapbox://mayack.sea',
  },
} as const
