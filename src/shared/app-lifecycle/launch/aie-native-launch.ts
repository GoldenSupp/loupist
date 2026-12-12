import product from '../identity/aie-product.json'

export function assertAieNativeLaunch(): void {
  if (!product.nativeLaunchEnabled) {
    throw new Error('Loupist AIE native launch is unavailable pending isolation checks')
  }
}
