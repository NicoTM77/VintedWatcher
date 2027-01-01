const VINTED =
  /^(?:www\.)?vinted\.(?:at|be|co\.uk|com|cz|de|dk|ee|es|fi|fr|gr|hr|hu|ie|it|lt|lu|lv|nl|pl|pt|ro|se|si|sk)$/
/** eBay sites with the name that its interface uses for them. */
const EBAY: Record<string, string> = {
  'ebay.de': 'EBAY_DE',
  'ebay.at': 'EBAY_AT',
  'ebay.ch': 'EBAY_CH',
  'ebay.com': 'EBAY_US',
  'ebay.co.uk': 'EBAY_GB',
  'ebay.es': 'EBAY_ES',
  'ebay.fr': 'EBAY_FR',
  'ebay.ie': 'EBAY_IE',
  'ebay.it': 'EBAY_IT',
  'ebay.nl': 'EBAY_NL',
  'ebay.pl': 'EBAY_PL',
}

export type Link =
  | { source: 'vinted'; url: URL; id: string }
  | { source: 'ebay'; url: URL; id: string; variation: string | null; marketplace: string }

export const isVintedItem = (url: URL) => VINTED.test(url.hostname) && /^\/items\/\d+/.test(url.pathname)

/** Finds the first link to an item. Shared text often has words around it. Tracking parameters are dropped. */
export function findLink(text: string): Link | null {
  for (const [match] of text.matchAll(/(?:https?:\/\/|\b(?:www\.|m\.)?(?:vinted|ebay)\.)[^\s<>"']+/gi)) {
    const address = match.replace(/[.,;:!?)\]]+$/, '')
    const parsed = URL.parse(/^https?:/i.test(address) ? address : `https://${address}`)
    if (!parsed) continue
    const host = parsed.hostname
    const vinted = /^\/items\/(\d{1,20})(-[^/]*)?\/?$/.exec(parsed.pathname)
    if (VINTED.test(host) && vinted?.[1]) {
      const site = host.startsWith('www.') ? host : `www.${host}`
      const url = new URL(`https://${site}/items/${vinted[1]}${vinted[2] ?? ''}`)
      return { source: 'vinted', url, id: vinted[1] }
    }
    const site = host.replace(/^(?:www|m)\./, '')
    const marketplace = Object.hasOwn(EBAY, site) ? EBAY[site] : undefined
    const id = /^\/itm\/(?:[^/]+\/)?(\d{9,15})\/?$/.exec(parsed.pathname)?.[1]
    if (marketplace && id) {
      const url = new URL(`https://www.${site}/itm/${id}`)
      const variation = /^[1-9]\d{0,18}$/.exec(parsed.searchParams.get('var') ?? '')?.[0] ?? null
      if (variation) url.searchParams.set('var', variation)
      return { source: 'ebay', url, id, variation, marketplace }
    }
  }
  return null
}
