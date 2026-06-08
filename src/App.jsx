import { useEffect, useMemo, useState } from "react";
import "./index.css";

const API_BASE_URL = "http://localhost:3001";

const extractVideoId = (rawUrl) => {
  try {
    const url = new URL(rawUrl.trim());
    const host = url.hostname.replace(/^www\./i, "").toLowerCase();

    if (host === "youtu.be") {
      const segment = url.pathname.split("/").filter(Boolean)[0];
      return segment || null;
    }

    if (host === "youtube.com" || host === "m.youtube.com") {
      const id = url.searchParams.get("v");
      return id || null;
    }

    return null;
  } catch (err) {
    return null;
  }
};

const chooseTrack = (tracks) => {
  // Prefer manually uploaded captions (not asr/auto-generated)
  const manual = tracks.find((t) => !t.kind && t.languageCode === "en");
  if (manual) return manual;
  const firstManual = tracks.find((t) => !t.kind);
  if (firstManual) return firstManual;
  return tracks[0];
};

const downloadTextFile = (filename, content) => {
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(link.href);
};

const vttToPlainText = (vtt) => {
  if (!vtt) return "";
  return vtt
    .split(/\r?\n/)
    .filter(
      (line) =>
        line.trim() &&
        !/^WEBVTT/i.test(line) &&
        !/^\d+$/.test(line) &&
        !/-->/.test(line)
    )
    .join("\n")
    .replace(/\n{2,}/g, "\n");
};

function App() {
  const [inputUrl, setInputUrl] = useState("");
  const [status, setStatus] = useState("Idle");
  const [error, setError] = useState("");
  const [lastDownloaded, setLastDownloaded] = useState("");

  // Pull url=? from the current page querystring.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const preset = params.get("url") || "";
    setInputUrl(preset);
    if (preset) {
      void handleDownload(preset);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const videoId = useMemo(() => extractVideoId(inputUrl), [inputUrl]);

  const handleDownload = async (rawUrl) => {
    const targetUrl = rawUrl || inputUrl;
    setError("");
    const id = extractVideoId(targetUrl || "");
    if (!id) {
      setStatus("Idle");
      setError("Please provide a valid YouTube video URL with a video id.");
      return;
    }

    setStatus("Fetching captions from backend...");
    try {
      const response = await fetch(`${API_BASE_URL}/api/captions/${id}`);
      const data = await response.json();

      if (!data.success) {
        throw new Error(data.error || "Failed to fetch captions");
      }

      // Convert VTT to plain text
      const plainText = vttToPlainText(data.content);

      // Download as .txt file
      downloadTextFile(`${id}-captions.txt`, plainText || data.content);

      setLastDownloaded(`${id} (${data.languageName})`);
      setStatus("Download complete");
    } catch (err) {
      console.error("Error:", err);
      setError(
        err instanceof Error
          ? err.message
          : "Failed to fetch captions. Make sure the backend server is running (npm run dev:server)."
      );
      setStatus("Idle");
    }
  };

  const onSubmit = (event) => {
    event.preventDefault();
    void handleDownload(inputUrl);
  };

  return (
    <main className="page">
      <section className="card">
        <header>
          <h1>YouTube Captions Downloader</h1>
          <p>
            Provide a YouTube video URL via the <code>url</code> query param or
            paste it below, then download captions as .txt.
          </p>
        </header>
        <form className="input-row" onSubmit={onSubmit}>
          <label className="sr-only" htmlFor="url">
            YouTube URL
          </label>
          <input
            id="url"
            name="url"
            type="url"
            placeholder="https://www.youtube.com/watch?v=..."
            value={inputUrl}
            onChange={(e) => setInputUrl(e.target.value)}
            autoComplete="off"
          />
          <button type="submit">Download captions</button>
        </form>
        <div className="status">
          <span className="pill">{status}</span>
          {videoId ? (
            <span className="meta">Video id: {videoId}</span>
          ) : (
            <span className="meta">Awaiting valid YouTube URL</span>
          )}
        </div>
        {error ? <div className="error">{error}</div> : null}
        {lastDownloaded ? (
          <div className="success">Saved: {lastDownloaded}</div>
        ) : null}
        <footer className="note">
          <p>
            <strong>Setup:</strong> Make sure both the React app and Node.js
            backend are running:
          </p>
          <ul>
            <li>
              Terminal 1: <code>npm run dev:server</code> (starts Express on
              port 3001)
            </li>
            <li>
              Terminal 2: <code>npm run dev</code> (starts Vite on port 5173)
            </li>
            <li>
              Or run both together: <code>npm run dev:all</code>
            </li>
          </ul>
        </footer>
      </section>
    </main>
  );
}

export default App;
