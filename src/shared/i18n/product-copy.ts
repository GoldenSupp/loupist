import type { TOptions } from 'i18next'
import { withEnglishPluralDefault } from './i18n-plural-family'
import { isCatalogObject } from './i18n-catalog-object'

// Preserve interpolation tokens, protocol/config identifiers, paths and upstream attribution.
const copyTokens =
  /\{\{[^{}]*\}\}|https?:\/\/[^\s<>]+|\bORCA_[A-Z0-9_]+|\borca(?:_\w+|:\/\/|\.ya?ml|-[a-z]+-view)|\borca(?:-ide|-dev|-cli)?(?![\w-])|\b(?:Orcas?|ORCA|(?:Loupist )?AIE)\b/g

export function productCopy(text: string): string {
  if (
    !/Orca|ORCA|orca|AIE|오르카/.test(text) ||
    /copyright|MIT license|upstream attribution/i.test(text)
  ) {
    return text
  }
  return text
    .replaceAll('오르카', 'Loupist')
    .replace(/\b([aA])n Orca\b/g, '$1 Loupist')
    .replace(copyTokens, (token, offset: number, source: string) => {
      if (token.startsWith('orca') && (source[offset - 1] === '.' || source[offset - 1] === '/')) {
        return token
      }
      switch (token) {
        case 'Orcas':
          return 'Loupists'
        case 'Orca':
        case 'ORCA':
        case 'Loupist AIE':
        case 'AIE':
          return 'Loupist'
        case 'orca':
        case 'orca-ide':
          return 'loupist'
        case 'orca-dev':
          return 'loupist-dev'
        case 'orca-cli':
          return 'loupist-cli'
        default:
          return token
      }
    })
}

export function brandCatalog(catalog: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(catalog).map(([key, value]) => [
      key,
      typeof value === 'string'
        ? productCopy(value)
        : isCatalogObject(value)
          ? brandCatalog(value)
          : value
    ])
  )
}

export function productTranslationDefaults(fallback: string, options?: TOptions): TOptions {
  const defaults = withEnglishPluralDefault(fallback, options)
  for (const name of Object.keys(defaults)) {
    if (name.startsWith('defaultValue') && typeof defaults[name] === 'string') {
      defaults[name] = productCopy(defaults[name])
    }
  }
  return defaults
}
