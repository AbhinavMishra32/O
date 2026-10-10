/**
 * What goes wrong with a document because of what the caller asked: not bugs.
 * The messages are written to be read: by you in the app, or by the agent,
 * which can try again.
 *
 *   DocumentNotFoundError   no document at that path
 *   InvalidDocumentError    a bad path, text that isn't there, too big
 *   DocumentConflictError   it changed since you opened it, or the path is taken
 *
 * Used by: parts/core-docs.ts; O's server turns them into 404 / 400 / 409.
 * Built:   4.3
 */
export class DocumentNotFoundError extends Error {}

export class InvalidDocumentError extends Error {}

export class DocumentConflictError extends Error {}
