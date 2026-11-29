# Visitor analytics

The game uses Cloudflare Web Analytics for aggregate visits, page views,
referrers, device/browser breakdowns, and page-performance measurements.
This is not gameplay tracking: no custom events for scores, selected songs,
microphone recordings, uploaded media, or player identifiers were added.

The public beacon identifier in `public/index.html` is not a secret or API
credential. The reporting dashboard requires the owner's Cloudflare login:

https://dash.cloudflare.com/9641657bffc47be58db4dbffab8d5de9/web-analytics/overview?siteTag~in=582ce8ca6c124286a0120f1dd3914350&excludeBots=Yes

Cloudflare configuration: `riffbound.net`, **Enable with JS Snippet installation**.
The same snippet supports `www.riffbound.net`. Keep manual installation selected;
do not add a second snippet or turn on automatic injection alongside it.

The external beacon is a nonblocking module after the game scripts and is not
part of the offline asset package. Its failure or blocking must not prevent
gameplay. Offline play and visits blocked by privacy tools may not be counted.
Counts start with installation, are not exact counts of distinct people, and
may take several minutes to appear. No AI calls or AI tokens are involved.

To remove collection, remove the beacon from `public/index.html`, bump the
offline cache revision, and republish. Cloudflare's **Disable** setting can also
stop collection. Preserve all game assets and player-local storage.

References:
- https://developers.cloudflare.com/web-analytics/about/
- https://developers.cloudflare.com/web-analytics/get-started/
- https://developers.cloudflare.com/web-analytics/faq/
