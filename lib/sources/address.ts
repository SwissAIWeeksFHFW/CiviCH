// Co-authored-by: Claude Code <noreply@anthropic.com>
// Which IP addresses the commune fetcher may connect to (ARCHITECTURE.md
// section 10): public unicast only. Checked on every resolved address at
// connect time, so a name that resolves (or re-resolves) to an internal
// host is refused.
import { BlockList, isIP } from "node:net";

// Two lists: BlockList also matches IPv4 addresses against IPv4-mapped IPv6
// rules, so one list with ::ffff:0:0/96 would refuse every IPv4 address.
const blockedV4 = new BlockList();
const blockedV6 = new BlockList();

// IPv4: "this network", private, shared (CGNAT), loopback, link-local,
// IETF protocol assignments, documentation, 6to4 relay, benchmarking,
// multicast and reserved (incl. broadcast).
for (const [net, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  blockedV4.addSubnet(net, prefix, "ipv4");
}

// IPv6: unspecified, loopback and IPv4-compatible (::/96), IPv4-mapped
// (::ffff:0:0/96; real DNS never answers with these, so they are refused
// rather than unwrapped), IPv4-translated, discard, documentation, unique
// local, link-local, multicast.
for (const [net, prefix] of [
  ["::", 96],
  ["::ffff:0:0", 96],
  ["64:ff9b::", 96],
  ["64:ff9b:1::", 48],
  ["100::", 64],
  ["2001:db8::", 32],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
] as const) {
  blockedV6.addSubnet(net, prefix, "ipv6");
}

/** True when `address` is a public unicast IP the fetcher may connect to. */
export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !blockedV4.check(address, "ipv4");
  if (family === 6) return !blockedV6.check(address, "ipv6");
  return false;
}
