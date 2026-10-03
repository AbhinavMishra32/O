/**
 * Errors that mean "the caller did something wrong", as opposed to bugs.
 * Core throws these; the server turns them into 400 / 404 responses with the
 * message shown to the user. Any other error is treated as a bug (500).
 */

/** The request doesn't make sense, e.g. an empty API key or an unknown provider. */
export class InvalidRequestError extends Error {}

/** The thing doesn't exist, or belongs to someone else (we don't say which). */
export class NotFoundError extends Error {}
