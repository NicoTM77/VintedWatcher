# Link import

Import is a convenience. Every field can be entered by hand, and a failed import never blocks saving.

## How a link gets in

| Way | Platform |
| --- | --- |
| "Add by link" on the dashboard and above the purchases. Opens a dialog for the link | All. Available |
| Apple Shortcut in the share menu that opens the Add screen with the link. Planned | iPhone and iPad. Needed because [iOS does not support share targets for web apps](https://caniuse.com/wf-app-share-targets). Set up once per device |
| Share from the Vinted or eBay app to the installed PWA | Android. Uses the Web Share Target feature. Planned |

Shared text often contains words around the link, so the app extracts the link. Tracking parameters are removed before it is stored.

## Flow

1. The server recognises the platform and item number.
2. It warns if this item number has already been recorded.
3. It requests the data once. Meanwhile the dialog shows that it is working, and it can be cancelled. Nothing is saved yet.
4. If it worked, the form opens filled in. A summary shows what was found and what is missing. If not, the dialog gives the reason and offers to try again or to go on by hand with link and item number.
5. The user corrects and completes the fields, then saves.
6. The main photo is saved with the item, because listings disappear.

### Adding details to a sale

"Add from link" on a sale reads the user's own listing and opens the edit form with the result. A list shows every change with the old value. Nothing is stored until the user saves, and the item of the sale is never changed.

- **Replaced:** listing title, asking price, offering date, link and item number. The photo is attached to the sale.
- **Kept:** the selling price, because the listing only contains the asking price, and the status.
- **Offering date:** Vinted only says how long ago something was put online, such as "20 h" or "2 Wochen". The form then takes the latest possible day, marked as approximate. A recorded date that fits stays.

There is no background polling, crawling or login to either platform. The app reads public item pages only, never account data.

## Vinted

Vinted has an API for [selected Pro sellers](https://pro-docs.svc.vinted.com). VintedWatcher deliberately does not use it, so that it works without any account. It reads the public item page.

Tested on 2027-01-01 from a home connection with plain requests. The pages answered normally (HTTP 200, about 1.7 MB). Besides a JSON-LD product block, which sold items lack, they contain the data that the page itself is built from.

| Field | Found |
| --- | --- |
| Title, description, brand, category, colour, condition | Yes |
| Price and currency | Yes, the listed price without buyer protection. Amounts in other currencies are only noted |
| Buyer protection | Yes |
| Shipping | The cheapest option |
| Main photo | Yes |
| Size, material | Yes, if the seller entered them. The material is added to the description |
| Day it was put online | Approximately, only from sites in German |
| Username of the seller, private or professional | Yes |
| Real name or address of the seller | No |
| Price actually paid, for example after an offer | No |

The importer combines the page data, JSON-LD and the Open Graph tags (title, description, photo). The page data is not a documented interface. If Vinted changes it, fields stay empty until the importer is adapted.

Constraints:

- Vinted's `robots.txt` allowed item pages for general clients on the test date. It bars several named AI crawlers, and its rules can change. The terms of use have not been read yet. This must happen before version 1.0.0.
- Other developers [report blocking by bot protection](https://dev.to/datakaz/how-to-scrape-vinted-in-2026-without-getting-blocked-2a59), so a hosted server may be treated differently from a home connection. Only the home connection has been tested so far.
- VintedWatcher does not work around blocks. It uses no proxies, browser imitation or CAPTCHA solving. If Vinted refuses, the app keeps the link and item number and opens the manual form. There is no other fallback. On a server that Vinted blocks, items are entered by hand.

## eBay

eBay's `robots.txt` prohibits automated access to its pages without permission. VintedWatcher uses the [Browse API](https://developer.ebay.com/develop/api/buy/browse_api.md) and never reads eBay web pages.

- The operator creates a free eBay developer account and enters the client ID and secret as environment variables. Without them, eBay links open the manual form.
- The item number is taken from links such as `ebay.de/itm/123456789012` and looked up with `getItemByLegacyId` for marketplace `EBAY_DE`.
- The API describes title, price, shipping options, condition, photos, seller, category and end date.
- The access token is kept until it expires. The [default limit is 5,000 calls per day](https://developer.ebay.com/develop/get-started/api-call-limits), far above the need here.
- Short links from the eBay app contain no item number. The app asks for the full link.
- Listings with several variations need a link in which one is chosen (`?var=`).
- Built from the documentation and tested with invented answers only. A test with real keys is still open.

## Limits on outgoing requests

The server opens addresses supplied by a user, so these limits apply to every request and every redirect:

- HTTPS only, to an explicit list of Vinted and eBay hosts and their image servers.
- Addresses that resolve to private or local networks are refused.
- At most 3 redirects, 10 seconds and 5 MB for a page or a photo.
- Imported text is treated as untrusted and displayed as plain text only.

## Tests

Parsers are tested against invented sample pages in the repository, not copies of real listings. CI does not contact Vinted or eBay.
