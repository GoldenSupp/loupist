import product from '../../../../src/shared/app-lifecycle/identity/aie-product.json' with { type: 'json' }

// Stop before profile preparation, executable discovery, helper builds or registration.
if (!product.nativeLaunchEnabled) {
  throw new Error('Loupist AIE native launch is unavailable pending isolation checks')
}
