/**
 * Errors thrown by store actions.
 */
import type { z } from 'zod';

/**
 * Thrown when an action would put something invalid into a store: a name that is too long, an
 * outfit with one piece, a plan for an outfit that no longer exists. The store is left unchanged.
 *
 * The check runs in every build, not only in development: persisted data is validated again on
 * the next launch, and a record that slipped through here would silently vanish there.
 *
 * `message` is short and safe to show to the user; `issues` has the details for logs.
 */
export class StoreValidationError extends Error {
  /** `path: problem` lines from the schema, when the failure came from one. */
  readonly issues: readonly string[];

  constructor(message: string, issues: readonly string[] = []) {
    super(message);
    this.name = 'StoreValidationError';
    this.issues = issues;
  }
}

/** Narrows an unknown thrown value to {@link StoreValidationError}. */
export function isStoreValidationError(value: unknown): value is StoreValidationError {
  return value instanceof StoreValidationError;
}

/**
 * Parses `value` with `schema` and returns the parsed result (transforms applied, unknown keys
 * removed).
 *
 * @param subject What is being saved, for the message: "That garment could not be saved."
 * @throws StoreValidationError when the value does not match.
 */
export function validated<T>(schema: z.ZodType<T>, value: unknown, subject: string): T {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const issues = result.error.issues.map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`);
  throw new StoreValidationError(
    `That ${subject} could not be saved. Check the details and try again.`,
    issues,
  );
}
