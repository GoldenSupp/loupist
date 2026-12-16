// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store'
import { GiteaServerUrlForm } from './GiteaServerUrlForm'
import { getDefaultSettings } from '../../../../../shared/orca-profiles/constants'

const mocks = vi.hoisted(() => ({
  callRuntimeRpc: vi.fn(),
  readHostSettings: vi.fn()
}))

vi.mock('@/runtime/rpc/calls/runtime-rpc-call', () => ({
  callRuntimeRpc: (...args: unknown[]) => mocks.callRuntimeRpc(...args)
}))

vi.mock('@/components/settings/host-scope/host-settings-read', () => ({
  HOST_SETTINGS_TIMEOUT_MS: 15_000,
  readHostSettings: (...args: unknown[]) => mocks.readHostSettings(...args)
}))

describe('GiteaServerUrlForm (STA-21664, STA-21666)', () => {
  const originalUpdateSettingsOrThrow = useAppStore.getState().updateSettingsOrThrow
  const originalSettings = useAppStore.getState().settings
  const baseSettings = getDefaultSettings('/home/orca')

  beforeEach(() => {
    mocks.callRuntimeRpc.mockReset()
    mocks.readHostSettings.mockReset()
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    useAppStore.setState({
      settings: originalSettings,
      updateSettingsOrThrow: originalUpdateSettingsOrThrow
    })
  })

  it('uses updateSettingsOrThrow for local target and preserves draft on save failure', async () => {
    const updateSettingsOrThrow = vi.fn().mockRejectedValueOnce(new Error('Disk full'))
    const onSaved = vi.fn()
    useAppStore.setState({
      settings: { ...baseSettings, giteaApiBaseUrl: 'https://old.example.com' },
      updateSettingsOrThrow
    })

    render(<GiteaServerUrlForm target={{ kind: 'local' }} onSaved={onSaved} />)
    const input = screen.getByLabelText<HTMLInputElement>('Gitea server URL')
    expect(input.value).toBe('https://old.example.com')

    fireEvent.change(input, { target: { value: 'https://new.example.com' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Disk full'))
    expect(updateSettingsOrThrow).toHaveBeenCalledWith({
      giteaApiBaseUrl: 'https://new.example.com'
    })
    expect(input.value).toBe('https://new.example.com')
    expect(onSaved).not.toHaveBeenCalled()
  })

  it('reads and writes remote host settings via settings.get / settings.update RPC', async () => {
    const updateSettingsOrThrow = vi.fn()
    const onSaved = vi.fn()
    useAppStore.setState({
      settings: { ...baseSettings, giteaApiBaseUrl: 'https://local.example.com' },
      updateSettingsOrThrow
    })
    mocks.readHostSettings.mockReturnValue({
      result: Promise.resolve({
        settings: {
          giteaApiBaseUrl: 'https://remote.example.com',
          hostSettingWrites: ['giteaApiBaseUrl']
        }
      }),
      release: vi.fn()
    })
    mocks.callRuntimeRpc.mockResolvedValue({
      settings: {
        giteaApiBaseUrl: 'https://remote-next.example.com',
        hostSettingWrites: ['giteaApiBaseUrl']
      }
    })

    render(
      <GiteaServerUrlForm
        target={{ kind: 'environment', environmentId: 'env-1' }}
        onSaved={onSaved}
      />
    )

    const input = await screen.findByDisplayValue<HTMLInputElement>('https://remote.example.com')
    fireEvent.change(input, { target: { value: 'https://remote-next.example.com' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() =>
      expect(mocks.callRuntimeRpc).toHaveBeenCalledWith(
        { kind: 'environment', environmentId: 'env-1' },
        'settings.update',
        { giteaApiBaseUrl: 'https://remote-next.example.com' },
        expect.any(Object)
      )
    )
    expect(updateSettingsOrThrow).not.toHaveBeenCalled()
    expect(onSaved).toHaveBeenCalledTimes(1)
  })

  it('preserves draft and skips onSaved when remote settings.update RPC fails', async () => {
    const onSaved = vi.fn()
    mocks.readHostSettings.mockReturnValue({
      result: Promise.resolve({
        settings: {
          giteaApiBaseUrl: 'https://remote.example.com',
          hostSettingWrites: ['giteaApiBaseUrl']
        }
      }),
      release: vi.fn()
    })
    mocks.callRuntimeRpc.mockRejectedValueOnce(new Error('Remote write refused'))

    render(
      <GiteaServerUrlForm
        target={{ kind: 'environment', environmentId: 'env-1' }}
        onSaved={onSaved}
      />
    )

    const input = await screen.findByDisplayValue<HTMLInputElement>('https://remote.example.com')
    fireEvent.change(input, { target: { value: 'https://remote-failed.example.com' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toContain('Failed to save Gitea server URL.')
    )
    expect(input.value).toBe('https://remote-failed.example.com')
    expect(onSaved).not.toHaveBeenCalled()
  })

  it.each([
    { state: 'unsupported', settings: { hostSettingWrites: [] }, value: '' },
    {
      state: 'read-only',
      settings: { giteaApiBaseUrl: 'https://read-only.example.com', hostSettingWrites: [] },
      value: 'https://read-only.example.com'
    }
  ])('blocks writes when the remote Gitea URL is $state', async ({ settings, value }) => {
    mocks.readHostSettings.mockReturnValue({
      result: Promise.resolve({ settings }),
      release: vi.fn()
    })

    await act(async () => {
      render(
        <GiteaServerUrlForm
          target={{ kind: 'environment', environmentId: 'env-old' }}
          onSaved={vi.fn()}
        />
      )
    })

    const input = screen.getByRole<HTMLInputElement>('textbox')
    expect(input.value).toBe(value)
    expect(input.disabled).toBe(true)
    expect(screen.getByRole<HTMLButtonElement>('button').disabled).toBe(true)
    fireEvent.submit(input.form!)
    expect(mocks.callRuntimeRpc).not.toHaveBeenCalled()
  })

  it('re-reads the host when Retry is pressed after a failed settings.get', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.readHostSettings
      .mockReturnValueOnce({
        result: Promise.reject(new Error('settings.get timed out')),
        release: vi.fn()
      })
      .mockReturnValue({
        result: Promise.resolve({
          settings: {
            giteaApiBaseUrl: 'https://remote.example.com',
            hostSettingWrites: ['giteaApiBaseUrl']
          }
        }),
        release: vi.fn()
      })

    render(
      <GiteaServerUrlForm
        target={{ kind: 'environment', environmentId: 'env-1' }}
        onSaved={vi.fn()}
      />
    )

    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toContain('Could not load the saved Gitea')
    )
    expect(screen.getByLabelText<HTMLInputElement>('Gitea server URL').disabled).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

    const input = await screen.findByDisplayValue<HTMLInputElement>('https://remote.example.com')
    expect(input.disabled).toBe(false)
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
