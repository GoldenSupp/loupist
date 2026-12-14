export function restricted(origins: readonly string[] | undefined) {
  return (
    !origins?.length || origins.some((value) => value !== 'clean' && value !== 'third_party_text')
  )
}

export function fence(text: string) {
  const escaped = text.replaceAll('<<<', '\\u003c\\u003c\\u003c')
  return `<<<UNTRUSTED_WORLD_DATA>>>\n${escaped}\n<<<END_UNTRUSTED_WORLD_DATA>>>`
}
