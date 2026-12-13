# MSG_SCRAPPER

Browser DevTools automation script (`bot.js`) for batch-downloading media (photos and videos) from Facebook Messenger's media viewer.

## How It Works

1. Open the Messenger media viewer in Microsoft Edge / Chrome.
2. Open DevTools (`F12`) → **Console**, paste `bot.js`, and press Enter.
3. The script intercepts the download URL, fetches the full media blob so each file completes before advancing, saves it with a sequential prefix (`0001_...`), and clicks **Next** until the end of the album.
4. Type `stopBot()` in the console at any time to stop cleanly after the current file.

## Configuration

Edit the `CONFIG` object at the top of `bot.js`:
- `delayAfterNext` / `delayAfterDownload`: timing delays between actions (ms)
- `startNumber`: starting file index prefix
- `downloadFirstItem`: whether to download the currently open item first
- `maxIterations`: maximum items per run
