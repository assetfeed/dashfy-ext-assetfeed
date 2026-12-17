# dashfy-ext-assetfeed

> [Dashfy](https://github.com/dashfy/dashfy) extension that shows how noisy a coin or stock was on its last full day, compared with the days before it. Data comes from [AssetFeed](https://assetfeed.com/market-data/api).

"Noise" is the number of times an asset is mentioned per day. The tile compares the last full day with the average of the earlier days and says it in plain words:

| Last full day compared with usual | Tile says                    |
| --------------------------------- | ---------------------------- |
| below 0.15x                       | Almost silent                |
| about 0.25x                       | A quarter of the usual noise |
| about 0.33x                       | A third of the usual noise   |
| about 0.5x                        | Half the usual noise         |
| 0.62x to 0.85x                    | Quieter than usual           |
| 0.85x to 1.15x                    | About the usual noise        |
| 1.15x to 1.35x                    | A bit louder than usual      |
| about 1.5x                        | 1.5 times the usual noise    |
| about 2x                          | Twice the usual noise        |
| about 3x, 4x, ...                 | 3 times the usual noise, ... |
| 10x or more                       | 10+ times the usual noise    |

Below the text, the tile shows the mention count for that day and the usual daily level.

## Features

- Works with crypto, stocks, ETFs, forex and commodities
- Works on a 7-day window. A longer window is optional
- The API key stays on the Dashfy server. The browser only gets the result
- Results are cached on the server, so frequent polling does not use up the request quota
- Theme support: works with all Dashfy themes (light and dark)

## Installation

The package is not on npm yet. Build it from source and add it to your Dashfy app:

```bash
git clone https://github.com/assetfeed/dashfy-ext-assetfeed.git
cd dashfy-ext-assetfeed
pnpm install
pnpm build

# in your Dashfy app
pnpm add /path/to/dashfy-ext-assetfeed
```

## Quick start

### 1. Get a key

Get an API key from [AssetFeed](https://assetfeed.com/market-data/api) and add it to your `.env` file:

```bash
ASSETFEED_API_KEY=your_api_key_here
```

How many days of history a key can read depends on the key. A 7-day window is the default.

### 2. Server setup

Register the client in your Dashfy server (`dashfy.server.ts`):

```ts
import { createAssetFeedClient } from 'dashfy-ext-assetfeed/client'
import { Dashfy } from '@getdashfy/server'

const dashfy = new Dashfy()

await dashfy.configureFromFile('./dashfy.config.yml')

dashfy.registerApi(
  'assetfeed',
  createAssetFeedClient({
    apiKey: process.env.ASSETFEED_API_KEY!,
  }),
)

await dashfy.start()
```

The key is read here, on the server. It is sent to AssetFeed in a request header and never reaches the browser.

### 3. Client setup

Register the widget in your React app (`App.tsx`):

```tsx
import { WidgetRegistry } from '@getdashfy/ui'
import { Noise } from 'dashfy-ext-assetfeed'

WidgetRegistry.addExtension('assetfeed', {
  Noise,
})
```

### 4. Dashboard configuration

Add the tile to `dashfy.config.yml`. The numbers change once a day, so poll every few hours:

```yaml
apis:
  pollInterval: 10800000 # 3 hours
dashboards:
  - title: Chatter
    columns: 2
    rows: 1
    widgets:
      - extension: assetfeed
        widget: Noise
        class: crypto
        symbol: BTC
        x: 0
        y: 0
        columns: 1
        rows: 1
      - extension: assetfeed
        widget: Noise
        class: stock
        symbol: AAPL
        x: 1
        y: 0
        columns: 1
        rows: 1
```

`apis.pollInterval` is shared by all poll-mode APIs in the project. The client also keeps each result in memory for 3 hours (`cacheTtl`), so a shorter interval does not cause more API requests.

## Client options

```ts
createAssetFeedClient({
  // AssetFeed API key (required)
  apiKey: process.env.ASSETFEED_API_KEY!,

  // API base URL
  baseUrl: 'https://api.assetfeed.com', // default

  // Request timeout in milliseconds
  timeout: 10_000, // default

  // Days of history to request: 3, 7, 14, 30, 90, 180 or 365
  days: 7, // default

  // How long a result is kept in memory, in milliseconds
  cacheTtl: 10_800_000, // default, 3 hours

  // How long a failed request is remembered before a retry, in milliseconds
  errorCacheTtl: 300_000, // default, 5 minutes
})
```

## API endpoints

| Endpoint | Parameters        | Returns                                              |
| -------- | ----------------- | ---------------------------------------------------- |
| `noise`  | `class`, `symbol` | Last full day, usual level, ratio, and the tile text |

## Available widgets

### `Noise`

| Parameter  | Type   | Required | Default       | Description                                            |
| ---------- | ------ | -------- | ------------- | ------------------------------------------------------ |
| `class`    | string | yes      | -             | `crypto`, `stock`, `etf`, `forex` or `commodity`       |
| `symbol`   | string | yes      | -             | Ticker or coin, for example `BTC`, `bitcoin` or `AAPL` |
| `title`    | string | no       | `"Noise"`     | Custom widget title                                    |
| `api`      | string | no       | `"assetfeed"` | API subscription ID                                    |
| `endpoint` | string | no       | `"noise"`     | API endpoint to call                                   |

For coins, use `BTC` or `bitcoin`, not a trading pair such as `BTCUSDT`.

## How the number is made

- The client asks for daily mention counts for the last 7 days.
- Data arrives with a delay. The current UTC day is dropped because it is not complete. The last full day is picked by its date, not by its position in the list.
- Days with zero mentions before the first day with mentions are dropped. A zero there can mean the asset was not tracked yet.
- The usual level is the average of the days before the last full day.
- At least 3 earlier days are needed. With fewer, or with an average of zero, the tile says there is nothing to compare with yet instead of dividing by zero.
- If the asset has no mentions at all, the tile says there is no data yet.

## Troubleshooting

### Missing API key

Set `ASSETFEED_API_KEY` and pass it to `createAssetFeedClient({ apiKey })`. The client throws if the key is empty.

### The AssetFeed API key was rejected (401)

The key is missing, wrong or revoked.

### The key does not allow this much history (403)

Lower `days` in `createAssetFeedClient`. The default of 7 is the smallest useful window.

### Unknown asset (422)

Check `class` and `symbol`. For coins use `BTC` or `bitcoin`, not `BTCUSDT`.

### Rate limit reached (429)

The key has used its hourly request quota. The tile retries after `errorCacheTtl`. Fewer tiles, or a longer `cacheTtl`, use fewer requests.

## Development

```bash
pnpm install
pnpm verify
```

## Contributing

Issues and pull requests for this extension go to [assetfeed/dashfy-ext-assetfeed](https://github.com/assetfeed/dashfy-ext-assetfeed). Changes to Dashfy itself belong in [dashfy/dashfy](https://github.com/dashfy/dashfy).

## License

This project is licensed under the AGPL-3.0 License. See the [LICENSE](./LICENSE) file for details.
