# Link import

Import is a convenience. Every field can be entered by hand, and a failed import never blocks saving.

## How a link gets in

| Way | Platform |
| --- | --- |
| Paste into the Add screen | All |
| Apple Shortcut in the share menu that opens the Add screen with the link | iPhone and iPad. Needed because [iOS does not support share targets for web apps](https://caniuse.com/wf-app-share-targets). Set up once per device |
| Share from the Vinted or eBay app to the installed PWA | Android. Uses the Web Share Target feature |

Shared text often contains words around the link, so the app extracts the link. Tracking parameters are removed before it is stored.

## Flow

1. The server recognises the platform and item number.
2. It warns if this item number has already been recorded.
3. It requests the data once and shows a preview. Nothing is saved yet.
4. The user corrects and completes the fields, then saves.
5. The main listing photo is saved locally, because listings disappear.

There is no background polling, crawling or login to either platform. The app reads public item pages only, never account data.

## Vinted

Vinted has an API for [selected Pro sellers](https://pro-docs.svc.vinted.com). VintedWatcher deliberately does not use it, so that it works without any account. It reads the public item page.

Tested on 2027-01-01 with one item on `vinted.de`, using a single plain request. The page answered normally (HTTP 200, about 1.7 MB) and contained a structured JSON-LD product block.

| Field | Found in the structured data |
| --- | --- |
| Title, description, brand, category, colour, condition | Yes |
| Price and currency | Yes. Probably the listed price without buyer protection; to be confirmed |
| Availability | Yes |
| Main photo | Yes |
| Size | No |
| Seller name or address | No |
| Price actually paid, shipping, fees | No |

The importer reads JSON-LD first and falls back to the page's Open Graph tags (title, description, photo).

Constraints:

- Vinted's `robots.txt` allowed item pages for general clients on the test date. It bars several named AI crawlers, and its rules can change. The terms of use still need to be read before release.
- Other developers [report blocking by bot protection](https://dev.to/datakaz/how-to-scrape-vinted-in-2026-without-getting-blocked-2a59), so a hosted server may be treated differently from a home connection. Milestone 0 tests both.
- VintedWatcher does not work around blocks. It uses no proxies, browser imitation or CAPTCHA solving. If Vinted refuses, the app keeps the link and item number and opens the manual form. There is no other fallback. On a server that Vinted blocks, items are entered by hand.

## eBay

eBay's `robots.txt` prohibits automated access to its pages without permission. VintedWatcher uses the [Browse API](https://developer.ebay.com/develop/api/buy/browse_api.md) and never reads eBay web pages.

- The operator creates a free eBay developer account and enters the client ID and secret as environment variables. Without them, eBay links open the manual form.
- The item number is taken from links such as `ebay.de/itm/123456789012` and looked up with `getItemByLegacyId` for marketplace `EBAY_DE`.
- The API describes title, price, shipping options, condition, photos, seller, category and end date.
- The access token is kept until it expires. The [default limit is 5,000 calls per day](https://developer.ebay.com/develop/get-started/api-call-limits), far above the need here.
- Short links from the eBay app contain no item number. The app asks for the full link unless testing finds a permitted way to resolve them.
- Listings with several variations may need a different API call. This is part of the milestone 0 test.

## Limits on outgoing requests

The server opens addresses supplied by a user, so these limits apply to every request and every redirect:

- HTTPS only, to an explicit list of Vinted and eBay hosts and their image servers.
- Addresses that resolve to private or local networks are refused.
- At most 3 redirects, 10 seconds and 5 MB for a page or 10 MB for a photo.
- Imported text is treated as untrusted and displayed as plain text only.

## Tests

Parsers are tested against invented sample pages in the repository, not copies of real listings. CI does not contact Vinted or eBay.
