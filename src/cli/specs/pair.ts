import type { CommandSpec } from '../discovery/command-spec'
import { CLI_GLOBAL_FLAGS as GLOBAL_FLAGS } from '../../shared/cli/cli-argument-boundary'

export const PAIR_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['pair'],
    summary: 'Pair another desktop with this running host',
    usage: 'orca pair [--address <host>] [--grant-desktop-control] [--rotate] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'address', 'grant-desktop-control', 'rotate'],
    notes: [
      'Paste the access link in Settings → Remote Orca Servers → Add Server.',
      '--address sets the host or IP the client should dial. By default the host chooses its LAN address.',
      'Network pairing can widen a loopback listener to all interfaces. An explicit --bind stays pinned.',
      '--rotate replaces an unused offer. Clients that already paired keep their access.',
      '--grant-desktop-control allows the paired client to drive this desktop. Any client with terminal access can also control this machine.',
      'Use `orca pair devices` to find the device ID and `orca pair revoke <id>` to remove access, including links made by that client.'
    ],
    examples: ['orca pair --address 100.64.1.20', 'orca pair --rotate --json']
  },
  {
    path: ['pair', 'devices'],
    summary: 'List paired devices and access links on this Orca server',
    usage: 'orca pair devices [--json]',
    allowedFlags: [...GLOBAL_FLAGS],
    notes: ['Run as the user running Orca on the server. A paired connection cannot manage access.']
  },
  {
    path: ['pair', 'revoke'],
    summary: 'Revoke access for a device or access link by ID',
    usage: 'orca pair revoke <id> [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'device-id'],
    positionalArgs: ['device-id'],
    destructive: true,
    notes: [
      'Run as the user running Orca on the server. Use an ID from `orca pair devices`.',
      'Revocation immediately disconnects the device and revokes any links it created.'
    ]
  }
]
