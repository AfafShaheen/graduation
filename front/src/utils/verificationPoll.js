// The code page asks the server every few seconds whether the e-mail was confirmed meanwhile
// (an admin can confirm it), so the graduate moves on without typing a code.
export const VERIFICATION_POLL_MS = 15000;

// Many graduates may wait on this page together, so the longer one waits the less often it asks.
export function verificationPollDelay(elapsedMs) {
  if (elapsedMs < 120000) return VERIFICATION_POLL_MS;
  return elapsedMs < 600000 ? 30000 : 60000;
}
export const ADMIN_CONFIRMED_MESSAGE = 'تم تأكيد بريدك الإلكتروني. جارٍ المتابعة...';

// 'ask' only while the page can be seen, nothing is being checked or finished, and a token exists
export function shouldAskVerification({ hasToken, visible, status, resetMode }) {
  if (resetMode || !hasToken || !visible) return false;
  return status !== 'verifying' && status !== 'success';
}
