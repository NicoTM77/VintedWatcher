/** Short readable name for a browser, or null if it cannot be recognised. */
export function deviceName(userAgent: string | null) {
  if (!userAgent) return null
  const find = (rules: [RegExp, string][]) => rules.find(([pattern]) => pattern.test(userAgent))?.[1]
  const browser = find([
    [/Edg/, 'Edge'],
    [/OPR\//, 'Opera'],
    [/Firefox|FxiOS/, 'Firefox'],
    [/Chrome|CriOS/, 'Chrome'],
    [/Safari/, 'Safari'],
  ])
  const system = find([
    [/iPhone/, 'iPhone'],
    [/iPad/, 'iPad'],
    [/Android/, 'Android'],
    [/Mac OS X/, 'Mac'],
    [/Windows/, 'Windows'],
    [/Linux/, 'Linux'],
  ])
  return [browser, system].filter(Boolean).join(' · ') || null
}
