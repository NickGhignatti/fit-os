# How Sync works

Sync keeps the devices of one account equal. The server only stores data it cannot read.

```mermaid
flowchart LR
  a[Device A: rows] --> pack[group by month, shorten ids, gzip, encrypt]
  pack --> server[(Supabase: sync_blocks)]
  server --> open[decrypt, merge row by row]
  open --> b[Device B: rows]
```

## Why this shape

- **Encrypted on the device.** The key comes from a recovery code of 20 symbols that never reaches the
  server. The price: lose the code and every device, and the data is gone.
- **Blocks, not rows.** One year of normal use, simulated, takes:

  | Format | KB |
  |---|---|
  | a row at a time, gzip | 585 |
  | a month at a time, gzip | 250 |
  | a month at a time, short ids, gzip (**chosen**) | 154 |
  | the same with Brotli | 123 |

  Random ids do not compress, so the ids inside a workout or a day are cut to 8 characters. Brotli is
  not in Chrome's `CompressionStream` yet, and a library for 20% is not worth it. Columnar formats
  gain about 8% over gzip.
- **No PowerSync Cloud.** Its free instances stop when unused, and it would be a second service.

## Rules

- Each row carries the time of its last change. The later change wins.
- A day of food changed on two devices is joined: everything logged on either is kept.
- Deletions are remembered (`deleted_docs`) and travel like changes.
- One active diet, and one weigh-in a day: the last one saved stays.
- A write names the version it replaces. If another device wrote first, the device reads again.

## Limits

10 MB per account and 300 MB in all, checked by `put_sync_block()`. When there is no room, changes stay on
the device and the app says so.

Code: `web/src/sync/`. Server: `supabase/migrations/20261224000000_sync.sql`.
