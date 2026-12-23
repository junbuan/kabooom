/**
 * The database's address, asking for its certificate to be checked. Hosts write `sslmode=require`, which pg takes to mean that today,
 * but its next major version will take it as other tools do: secure, yet trusting whoever answers. Only the words that pg reads that
 * way now are changed; an address that turns security off, or asks for the other meanings with `uselibpqcompat`, is left alone.
 */
export function withCheckedSsl(url: string): string {
  if (/[?&]uselibpqcompat=true(?=&|$)/.test(url)) return url;
  return url.replace(/([?&]sslmode=)(?:prefer|require|verify-ca)(?=&|$)/, '$1verify-full');
}
