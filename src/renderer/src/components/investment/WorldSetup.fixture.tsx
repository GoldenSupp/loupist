import { defineFixture } from '../../component-fixtures/component-fixture'
import { WorldSetup } from './WorldSetup'

export const setup = defineFixture({
  width: 460,
  render: () => <WorldSetup state="setup-required" workspace="example" />
})
export const unavailable = defineFixture({
  width: 460,
  render: () => <WorldSetup state="missing-binary" workspace="example" />
})
