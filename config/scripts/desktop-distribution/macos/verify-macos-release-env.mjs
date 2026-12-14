#!/usr/bin/env node

const env = process.env
if (!env.APPLE_KEYCHAIN_PROFILE && !(env.APPLE_ID && env.APPLE_APP_SPECIFIC_PASSWORD)) {
  throw new Error(
    'Developer ID builds require APPLE_KEYCHAIN_PROFILE or APPLE_ID and APPLE_APP_SPECIFIC_PASSWORD for notarytool'
  )
}
if (env.CSC_LINK && !env.CSC_KEY_PASSWORD) {
  throw new Error('Provide CSC_KEY_PASSWORD for the Developer ID certificate in CSC_LINK')
}
