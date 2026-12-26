# Fetch published Fashion Kingdom looks

Use the Potencia Dashboard public CMS feed to render Fashion Kingdom looks on a website. The feed returns JSON. You do not parse Markdown.

The dashboard origin is `https://dashboard.potenciaapps.com.br`.

## Call the list endpoint

Request published looks for the Fashion Kingdom project.

```
GET https://dashboard.potenciaapps.com.br/api/cms/public/looks?projectSlug=fashion-kingdom
```

`projectSlug` is required. The response is `{ "looks": [ ... ] }`, ordered by `lookNumber` ascending. Pieces inside each look are ordered by `sortOrder` ascending.

## Call the item endpoint

Request one published look by slug.

```
GET https://dashboard.potenciaapps.com.br/api/cms/public/looks/hermione?projectSlug=fashion-kingdom
```

The response is `{ "look": { ... } }`. Pass `projectSlug` when the same slug exists in more than one project.

## Fetch from your website server

Fetch these URLs from a React Server Component or a route handler on the website. Do not call the dashboard from the browser on another origin.

Production CORS on the dashboard allows only localhost `/api` during local development. A browser fetch from the public website origin fails.

## Handle missing and ambiguous slugs

- `404` means the look is missing or not `published`. Treat drafts, scheduled looks, and archived looks as not found.
- `409` on the item route means more than one published look uses that slug. Add `?projectSlug=fashion-kingdom`.
- `400` on the list route means `projectSlug` is missing.
- `503` means CMS storage is not configured.

Do not change `{ articles }` on `GET /api/cms/public`. Looks live only under `/api/cms/public/looks`.

## Match the cache lifetime

Successful list and item responses send:

```
Cache-Control: public, s-maxage=30, stale-while-revalidate=300
```

Revalidate the website fetch at 30 seconds so it matches `s-maxage`.

## Render piece cards

Render a look grid from `looks`, then a card per `pieces` entry. Use `photoUrl` as a remote image. Do not download photos into your own bucket for this catalog.

Affiliate anchors must use `rel="sponsored noopener"` and `target="_blank"`.

```html
<a href="{{affiliateUrl}}" rel="sponsored noopener" target="_blank">
  {{name}}
</a>
```

## Change a look after launch

Editors change character, status, photo URLs, and affiliate URLs in **Website CMS** at `/cms/fashion-kingdom` (open the **Fashion Kingdom** project from `/cms` and switch to **Looks**).

Agents use `upsert_look` and `publish_look` on `https://dashboard.potenciaapps.com.br/api/cms/mcp` with a `kbn_` bearer token.

The Fashion Kingdom catalog is seeded at deploy time with `INSERT OR IGNORE`. A second seed does not overwrite an edited `photoUrl`. After launch, fix URLs in the dashboard, not in the seed file.

## Request and response

List payload shape:

```json
{
  "looks": [
    {
      "projectSlug": "fashion-kingdom",
      "slug": "hermione",
      "lookNumber": 1,
      "character": "Hermione",
      "title": "Hermione",
      "coverImageUrl": "https://img.ltwebstatic.com/v4/j/dps/PS202611041600/01bb2e3b1d5ece17c4cbf68c6360baa13fc894548bd038e8b5258f86ad3b9e5a_thumbnail_405x552.jpg",
      "publishedAt": "2026-12-19T03:18:00.000Z",
      "updatedAt": "2026-12-19T03:18:00.000Z",
      "pieces": [
        {
          "slug": "cardigan",
          "name": "Cardigan",
          "photoUrl": "https://img.ltwebstatic.com/v4/j/dps/PS202611041600/01bb2e3b1d5ece17c4cbf68c6360baa13fc894548bd038e8b5258f86ad3b9e5a_thumbnail_405x552.jpg",
          "affiliateUrl": "https://onelink.shein.com/64/6bpaj841xsmv?ismg_ol=DCdJC4GX8hm_01_KOC-C",
          "sortOrder": 0
        }
      ]
    }
  ]
}
```

Seeded look slugs are `hermione`, `luna`, `draco`, and `harry`.
