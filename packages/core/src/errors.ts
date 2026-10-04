/**
 * Errors that mean "the caller did something wrong", as opposed to bugs.
 * Core throws these; the server turns them into HTTP responses with the
 * message shown to the user. Any other error is treated as a bug (500).
 */

/** The request doesn't make sense, e.g. an empty API key or an unknown provider. → 400 */
export class InvalidRequestError extends Error {}

/** The thing doesn't exist, or belongs to someone else (we don't say which). → 404 */
export class NotFoundError extends Error {}

/** The request clashes with something that already exists, e.g. a second agent with the same name. → 409 */
export class ConflictError extends Error {}
