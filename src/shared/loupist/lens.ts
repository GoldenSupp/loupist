export function adjusted({ metric, basis }: { metric: string; basis?: string }) {
  return (
    /^(adjusted|non-gaap):/.test(metric) ||
    /non[-_ ]?gaap|adjusted|조정|調整後|调整后|ajustado|bereinigt|ajusté/i.test(basis ?? '')
  )
}
