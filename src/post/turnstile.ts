import * as cheerio from 'cheerio';

export function findTurnstileChallenge(html: unknown, message?: string) {
  if (/turnstile/i.test(message || '') ||
      (typeof html === 'string' && cheerio.load(html)('#dc-turnstile, .cf-turnstile').length)) {
    return { type: 'turnstile' as const };
  }
}
