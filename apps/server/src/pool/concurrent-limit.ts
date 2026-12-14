// Adapted from lidge-jun/opencodex (MIT): src/routing/concurrent-limit.ts
/**
 * Some upstreams (Kimi Code among them) answer a burst over their in-flight concurrency cap with
 * 403 or 429. That clears as soon as a request finishes, so it must not park the credential like a
 * permission refusal does. Refusals about billing or a longer plan window are left as they are.
 */

/** Cooldown for a concurrency cap that names no `retry-after`. */
export const CONCURRENT_LIMIT_COOLDOWN_MS = 5_000;

const URL_PATTERN = /https?:\/\/[^\s"'<>)\]}]+/gi;

const CONCURRENT_LIMIT_WORDS =
  /(?:concurrent[\s_-]?(?:requests?|calls?|connections?)[\s_-]?limit|concurrency[\s_-]?limit|too many concurrent|并发(?:请求|数)?(?:过多|过高|超限|达到上限|限制))/i;

const CREDIT_OR_BALANCE_WORDS =
  /\b(?:billing|credit(?:s|\s+balance)?|insufficient[\s_-]?(?:balance|credit|funds|quota)|out of credits|payment[\s_-]?required|top[\s_-]?up|recharge|balance[\s_-]?(?:exhausted|insufficient|too low))\b|余额不足|欠费|充值/i;

/** A dated reset means a quota window, not a burst. */
const RESET_WINDOW_WORDS =
  /\b(?:resets?\s+(?:at|in|on)\b|period starts on\b|\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2})?)/i;

const LONG_WINDOW_WORDS =
  /\b(?:usage[\s_-]?limit|limit.{0,24}resets|per[\s_-]?(?:hour|day|week|month)|hours?|hourly|daily|weekly|monthly|[rt]p[dh]|quota|allowance|billing[\s_-]?cycle)\b|额度|用量|套餐|限额已用完|小时|每天|每日|每周|每月/i;

export function isConcurrentRequestLimit(status: number, body: string): boolean {
  if (status !== 403 && status !== 429) return false;
  const text = body.replace(URL_PATTERN, " ");
  return (
    CONCURRENT_LIMIT_WORDS.test(text) &&
    !CREDIT_OR_BALANCE_WORDS.test(text) &&
    !RESET_WINDOW_WORDS.test(text) &&
    !LONG_WINDOW_WORDS.test(text)
  );
}
