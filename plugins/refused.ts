/**
 * What a network's answer says about the copy, shared by the channel plugins
 * in this repository.
 */
export type Cause = "auth" | "content" | "rate" | "network" | "unknown";

/** An answer the network gave, with the HTTP status that says what kind it was. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Why a network that answered `status` refused, or undefined when the status states no refusal. `also` are statuses this network refuses content with. */
export function causeOf(status: number, also: readonly number[] = []): Cause | undefined {
  if (status === 401 || status === 403) return "auth";
  if (status === 429) return "rate";
  return [400, 422, ...also].includes(status) ? "content" : undefined;
}

export const refusal = (cause: Cause, message: string) => ({ success: false, message, copy: { refused: { cause, message } } });

/**
 * A refusal the network stated: nothing was posted, so moss may send again.
 * Any other failure leaves it unknown whether a copy exists, so `refused`
 * throws it.
 */
export const stated = (e: unknown, also?: readonly number[]): e is ApiError => e instanceof ApiError && !!causeOf(e.status, also);

export function refused(e: unknown, also?: readonly number[]) {
  if (!stated(e, also)) throw e;
  return refusal(causeOf(e.status, also)!, e.message);
}
