/**
 * SMS delivery layer. No provider is connected yet: schools hand the
 * activation code to the parent themselves. A provider (Twilio, a local
 * bulk-SMS company, …) can be added here later without touching parent accounts.
 */
export interface SmsProvider {
  name: string;
  send(to: string, body: string): Promise<void>;
}

export function getSmsProvider(): SmsProvider | null {
  return null;
}
