/** What went wrong, for callers that react differently to each. */
export type ErrorKind =
  'auth' | 'network' | 'not_found' | 'validation' | 'unknown'

/** An error our API clients raise on purpose, tagged with its kind. */
export class AppError extends Error {
  override readonly name = 'AppError'

  constructor(
    message: string,
    readonly kind: ErrorKind = 'unknown'
  ) {
    super(message)
  }
}

/** Whether `error` is one of ours, of this kind if one is given. */
export function isAppError(
  error: unknown,
  kind?: ErrorKind
): error is AppError {
  return (
    error instanceof AppError && (kind === undefined || error.kind === kind)
  )
}

// Helper to extract meaningful error messages
export function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  if (typeof error === 'string') return error
  return 'An unexpected error occurred'
}
