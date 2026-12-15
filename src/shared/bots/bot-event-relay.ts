import product from '../app-lifecycle/identity/loupist-product.json'

// Event delivery only. A provider's direct tools and MCP sign-ins are independent.
const RELAY_SOURCES = new Set(['slack', 'github', 'linear', 'discord', 'webhooks', 'webhook'])

export function botEventRelayUnavailable(
  source: string,
  configured = product.hostedServicesEnabled
): boolean {
  return !configured && RELAY_SOURCES.has(source)
}
