# facebook-video-downloader

Cloudflare Worker that extracts hd/sd URLs from public Facebook videos and reels.

## API

`GET https://facebook-video-downloader.edjomajibusiness29.workers.dev/?url=<facebook-url>`

Returns JSON: `{hd, sd, title, video_id}`. Add `&debug=1` for per-strategy attempts.

Strategies: cookie warm-up, embed plugin, video embed, watch/reel (desktop headers),
mobile/Android watch, mbasic, original URL, then GraphQL with lsd/fb_dtsg tokens.

## Web UI

https://elprofe-dr.github.io/facebook-video-downloader/

Deploy: Cloudflare Workers Builds from this repo (`npx wrangler deploy`, free plan).
