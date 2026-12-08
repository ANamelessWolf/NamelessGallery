import { HttpException, HttpStatus } from '@nestjs/common';

/** Tiny in-memory limiter for pairing attempts (per client IP). */
export class PairingRateLimiter {
  private readonly attempts = new Map<string, number[]>();

  constructor(
    private readonly maxAttempts = 5,
    private readonly windowMs = 60_000,
  ) {}

  check(key: string, now = Date.now()): void {
    const recent = (this.attempts.get(key) ?? []).filter((t) => now - t < this.windowMs);
    if (recent.length >= this.maxAttempts) {
      throw new HttpException('Too many pairing attempts, wait a minute', HttpStatus.TOO_MANY_REQUESTS);
    }
    recent.push(now);
    this.attempts.set(key, recent);
  }
}
