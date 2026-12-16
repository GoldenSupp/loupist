// Only a host with a configured event relay can report that it needs sign-in.
export function orcaCloudNeedsSignIn(status: string | null | undefined): boolean {
  return status === 'signed-out' || status === 'needs-sign-in'
}

/** The headless Loupist server's hostname, as `loupist auth login` and its approval page name it; null on a
 *  computer with a Loupist window, which signs in from its own Settings; undefined when an older host
 *  didn't say which it is. */
export type OrcaSignInServer = string | null | undefined

export function thisHost(server: OrcaSignInServer): string {
  return server ? `This Loupist server (${server})` : 'This computer'
}

export function hostNotSignedIn(server: OrcaSignInServer): string {
  return `${thisHost(server)} isn't signed in to its event relay`
}

/**
 * How a headless server signs in, for the bot to relay (`bot`) or for its owner to read (`owner`);
 * null on a computer with a Loupist window. Only the owner signs in: whoever approves picks the account.
 */
export function serverSignInSteps(
  server: OrcaSignInServer,
  botName: string,
  reader: 'bot' | 'owner'
): string | null {
  if (!server) {
    return null
  }
  // A sign-in the relay refuses is still signed in on the server, where only --switch starts again.
  const command = `\`loupist auth login\` in a terminal on ${server} (\`loupist auth login --switch\` if it says the server is already signed in)`
  return reader === 'bot'
    ? `Your owner can sign it in by running ${command}, or with Sign in on ${botName}'s Connectors tab in Loupist on their computer.`
    : `Run ${command}, or use Sign in on ${botName}'s Connectors tab in Loupist on your computer.`
}

/** For a host that didn't say whether it has a window (an older one): how it signs in if it has none. */
export function unknownHostSignInHint(server: OrcaSignInServer): string | null {
  return server === undefined
    ? 'On a server with no Loupist window, `loupist auth login` on it signs it in.'
    : null
}

/** `text`, then how a headless server signs in when the host is one. */
export function withServerSignInSteps(
  text: string,
  server: OrcaSignInServer,
  botName: string,
  reader: 'bot' | 'owner'
): string {
  const steps = serverSignInSteps(server, botName, reader)
  return steps ? `${text} ${steps}` : text
}
