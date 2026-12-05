export abstract class DomainError extends Error {
  abstract readonly status: number;
  /** A stable machine-readable name for the refusal, for clients that must tell it from others of the same status. */
  readonly code?: string;
}
