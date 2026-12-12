import type { createHoldingHost } from '../aie/holding-rule/host'

export class HoldingReceiver {
  private host?: ReturnType<typeof createHoldingHost>

  constructor(private readonly available: () => boolean) {}

  bind(create: typeof createHoldingHost) {
    if (!this.available()) {
      return
    }
    this.close()
    const host = create()
    this.host = host
    return {
      control: (raw: unknown) =>
        this.host === host && this.available() ? host.control(raw) : ('offline' as const),
      receive: host.receive,
      close: () => {
        if (this.host === host) {
          this.close()
        }
      }
    }
  }

  close() {
    this.host?.close()
    this.host = undefined
  }
}
