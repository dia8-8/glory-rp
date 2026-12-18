// Errors shown to the player as-is (bilingual "English / عربي" text). Server only.
export class OrderError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}
/** A problem with the coupon code — the cart removes the coupon. */
export class CouponError extends OrderError {}
