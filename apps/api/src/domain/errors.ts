export abstract class DomainError extends Error {
  abstract readonly status: number;
  /** A stable machine-readable name for the refusal, for clients that must tell it from others of the same status. */
  readonly code?: string;
  /** Fields the response body carries beside the standard ones, for a refusal the client must act on. */
  readonly details?: Record<string, unknown>;
}
