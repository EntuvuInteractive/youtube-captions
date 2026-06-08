# YouTube Captions Downloader

A React + Node.js/Express app that downloads YouTube captions. The backend server handles YouTube requests to bypass origin/signature validation issues, and the React frontend provides a simple UI for downloading captions as `.txt` files.

## Quick Start

```bash
npm install
npm run dev:all
```

This runs both the backend and frontend concurrently:

- **Backend (Express):** `http://localhost:3001` – handles YouTube API requests
- **Frontend (Vite):** `http://localhost:5173` – React UI

Or run separately in different terminals:

- Terminal 1: `npm run dev:server` (Express server)
- Terminal 2: `npm run dev` (Vite dev server)

## How It Works

1. Enter a YouTube URL (e.g., `https://www.youtube.com/watch?v=...`) or paste the URL as a query param (`?url=...`).
2. The app extracts the video ID and sends it to the backend.
3. The backend (`/api/captions/:videoId`) fetches the watch page, extracts caption tracks, and returns the caption content.
4. The frontend converts VTT captions to plain text and triggers a browser download as `{videoId}-captions.txt`.

## API Endpoints

### GET `/api/captions/:videoId`

Fetches captions for a YouTube video.

**Request:**

```
GET http://localhost:3001/api/captions/dQw4w9WgXcQ
```

**Response:**

```json
{
  "success": true,
  "videoId": "dQw4w9WgXcQ",
  "languageCode": "en",
  "languageName": "English",
  "content": "WEBVTT\n\n00:00:00.000 --> 00:00:02.000\nWe're no strangers to love...\n"
}
```

## Notes

- The backend prefers manually uploaded captions over auto-generated ones (ASR).
- If a video doesn't have accessible captions, the API returns an error.
- The VTT content is converted to plain text (timestamps removed) for easier reading.

## Scripts

- `npm run dev` – Start Vite dev server (frontend only)
- `npm run dev:server` – Start Express backend server
- `npm run dev:all` – Start both servers concurrently
- `npm run build` – Build production React app
