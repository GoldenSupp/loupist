import type { OrcaCloudAuthConfig } from './profile-cloud-auth-config'

const origin = 'https://auth.example.test'
export const cloudAuthFixture: OrcaCloudAuthConfig = {
  apiBaseUrl: origin,
  authorizeEndpoint: `${origin}/authorize`,
  sessionEndpoint: `${origin}/session`,
  refreshEndpoint: `${origin}/refresh`,
  capabilitiesEndpoint: `${origin}/capabilities`,
  profileEndpoint: `${origin}/profile`,
  orgEndpoint: `${origin}/org`,
  logoutEndpoint: `${origin}/logout`,
  relayTokenEndpoint: `${origin}/relay-token`,
  connectorTokenEndpoint: `${origin}/connector-token`,
  relayDirectorUrl: origin,
  clientId: 'fixture',
  scope: 'openid'
}
