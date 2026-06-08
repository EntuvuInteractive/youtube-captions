import express from "express";
import cors from "cors";
import puppeteer from "puppeteer";
import ytdl from "ytdl-core";

const app = express();
const PORT = 3001;

app.use(cors());
app.use(express.json());

// Launches a headless browser, clicks captions, and captures /api/timedtext
async function fetchYouTubeCaption(videoId) {
  let browser;
  try {
    browser = await puppeteer.launch({
      headless: false,
      args: ["--no-sandbox", "--disable-setuid-sandbox"],
    });

    const page = await browser.newPage();
    await page.setUserAgent(
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
    );
    await page.setViewport({ width: 1920, height: 1080 });
    await page.setExtraHTTPHeaders({ "accept-language": "en-US,en;q=0.9" });
    // Pre-set consent cookies to avoid the consent page blocking timedtext
    await page.setCookie(
      {
        name: "CONSENT",
        value: "YES+cb.20220421-03-p0.en+FX",
        domain: ".youtube.com",
      },
      {
        name: "CONSENT",
        value: "YES+cb.20220421-03-p0.en+FX",
        domain: ".google.com",
      }
    );

    let captionResponse = null;
    let lastTimedtextUrl = null;

    // Intercept responses and capture any timedtext API response with detailed logging
    page.on("response", async (response) => {
      const url = response.url();
      if (!url.includes("/api/timedtext")) return;

      lastTimedtextUrl = url;
      try {
        const status = response.status();
        const headers = response.headers();
        const buf = await response.buffer();
        const body = buf.toString("utf8");
        console.log("--- timedtext response ---");
        console.log("URL:", url);
        console.log(
          "status:",
          status,
          "content-type:",
          headers["content-type"],
          "content-length:",
          headers["content-length"],
          "byteLength:",
          buf?.length || 0
        );
        console.log("body first 500 chars:", body.substring(0, 500));
        if (buf && buf.length > 0) {
          captionResponse = { url, body };
        }
      } catch (e) {
        console.log("Could not capture response body", e.message);
      }
    });

    const watchUrl = `https://www.youtube.com/watch?v=${videoId}`;
    console.log(`Loading: ${watchUrl}`);

    await page.goto(watchUrl, { waitUntil: "networkidle2", timeout: 30000 });

    await page.waitForSelector("video", { timeout: 10000 }).catch(() => null);
    await new Promise((resolve) => setTimeout(resolve, 2000));

    // Click play button first
    console.log("Looking for play button...");
    const playBtn = await page.evaluate(() => {
      const btn = document.querySelector(
        'button[aria-label="Play"], button[title="Play"]'
      );
      if (btn) {
        btn.click();
        return true;
      }
      return false;
    });
    if (playBtn) {
      console.log("Play button clicked, waiting for playback...");
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }

    // Debug: list all buttons with captions/subtitle keywords
    const allButtons = await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll("button")).map(
        (b) => ({
          ariaLabel: b.getAttribute("aria-label"),
          title: b.getAttribute("title"),
          textContent: b.textContent.trim().substring(0, 30),
        })
      );
      return buttons.filter(
        (b) =>
          (b.ariaLabel &&
            (b.ariaLabel.toLowerCase().includes("caption") ||
              b.ariaLabel.toLowerCase().includes("subtitle"))) ||
          (b.title &&
            (b.title.toLowerCase().includes("caption") ||
              b.title.toLowerCase().includes("subtitle")))
      );
    });
    console.log(
      "Found caption/subtitle buttons:",
      JSON.stringify(allButtons, null, 2)
    );

    // Try multiple selectors for captions button
    let captionButton = await page.$(
      '[aria-label*="caption" i], [aria-label*="subtitle" i]'
    );
    if (!captionButton) {
      captionButton = await page.$('button[aria-label="Turn on captions"]');
    }
    if (!captionButton) {
      captionButton = await page.$('button[aria-label="Captions"]');
    }
    if (!captionButton) {
      // Fallback: search by title attribute
      captionButton = await page.evaluate(() => {
        const btn = Array.from(document.querySelectorAll("button")).find(
          (b) =>
            (b.getAttribute("aria-label") || "")
              .toLowerCase()
              .includes("caption") ||
            (b.getAttribute("title") || "").toLowerCase().includes("caption") ||
            (b.getAttribute("aria-label") || "")
              .toLowerCase()
              .includes("subtitle")
        );
        return btn;
      });
    }

    if (captionButton) {
      console.log("Found captions button, clicking...");
      await captionButton.click();
      await new Promise((resolve) => setTimeout(resolve, 2000));

      // Verify captions turned on
      const captionState = await page.evaluate(() => {
        const captions = document.querySelector(".ytp-caption-window");
        return { caption_window_visible: !!captions };
      });
      console.log("Caption state after click:", captionState);
    } else {
      console.log("No captions button found after all selectors");
    }

    // If we didn't get body via interception, try fetching with page fetch (keeps cookies)
    if (!captionResponse && lastTimedtextUrl) {
      console.log("Fetching timedtext via page.evaluate with cookies...");
      try {
        const result = await page.evaluate(async (u) => {
          const res = await fetch(u, { credentials: "include" });
          const text = await res.text();
          return {
            status: res.status,
            contentType: res.headers.get("content-type"),
            contentLength: res.headers.get("content-length"),
            text,
          };
        }, lastTimedtextUrl);
        console.log("--- timedtext fetch via page.evaluate ---");
        console.log(
          "status:",
          result?.status,
          "content-type:",
          result?.contentType,
          "content-length:",
          result?.contentLength,
          "length:",
          result?.text?.length || 0
        );
        console.log("body first 500 chars:", result?.text?.substring?.(0, 500));
        if (result?.text && result.text.length > 0) {
          captionResponse = { url: lastTimedtextUrl, body: result.text };
        }
      } catch (e) {
        console.log("evaluate fetch failed", e.message);
      }
    }

    // Fallback: use ytInitialPlayerResponse captionTracks baseUrl
    if (!captionResponse) {
      console.log("Attempting captionTracks fallback...");
      try {
        const trackResult = await page.evaluate(async () => {
          try {
            const ypr = window.ytInitialPlayerResponse;
            const tracks =
              ypr?.captions?.playerCaptionsTracklistRenderer?.captionTracks ||
              [];
            if (!tracks.length) return { error: "no tracks" };

            const preferred =
              tracks.find((t) => t.languageCode === "en") || tracks[0];
            let url = preferred.baseUrl || "";
            if (!url) return { error: "no baseUrl" };
            if (!url.includes("fmt=")) {
              url += (url.includes("?") ? "&" : "?") + "fmt=json3";
            }

            const res = await fetch(url, { credentials: "include" });
            const text = await res.text();
            return {
              url,
              status: res.status,
              contentType: res.headers.get("content-type"),
              contentLength: res.headers.get("content-length"),
              length: text.length,
              text,
            };
          } catch (err) {
            return { error: err?.message || "track fetch failed" };
          }
        });

        console.log(
          "--- captionTracks fallback ---",
          trackResult?.url || trackResult?.error || "no result"
        );
        console.log(
          "status:",
          trackResult?.status,
          "content-type:",
          trackResult?.contentType,
          "content-length:",
          trackResult?.contentLength,
          "length:",
          trackResult?.length || 0
        );
        console.log(
          "body first 500 chars:",
          trackResult?.text?.substring?.(0, 500)
        );

        if (trackResult?.text && trackResult.text.length > 0) {
          captionResponse = { url: trackResult.url, body: trackResult.text };
        }
      } catch (e) {
        console.log("captionTracks fallback failed", e.message);
      }
    }

    if (captionResponse && captionResponse.body) {
      console.log("Successfully captured caption response body");

      const captionText = extractCaptionText(captionResponse.body);
      if (captionText && captionText.length > 0) {
        return {
          success: true,
          videoId,
          languageCode: "en",
          languageName: "English",
          content: captionText,
        };
      }
    }

    // Final fallback: use ytdl-core to fetch captionTracks without puppeteer
    console.log("Attempting ytdl-core fallback...");
    try {
      const info = await ytdl.getInfo(videoId);
      const tracks =
        info?.player_response?.captions?.playerCaptionsTracklistRenderer
          ?.captionTracks || [];
      if (!tracks.length) {
        throw new Error("no caption tracks from ytdl");
      }
      const preferred =
        tracks.find((t) => t.languageCode === "en") || tracks[0];
      let url = preferred.baseUrl || "";
      if (!url) {
        throw new Error("no baseUrl on track");
      }
      if (!url.includes("fmt=")) {
        url += (url.includes("?") ? "&" : "?") + "fmt=json3";
      }

      const res = await fetch(url);
      const text = await res.text();
      console.log(
        "--- ytdl-core caption fetch --- status:",
        res.status,
        "len:",
        text?.length || 0
      );
      console.log("body first 500 chars:", text?.substring?.(0, 500));

      const captionText = extractCaptionText(text);
      if (captionText && captionText.length > 0) {
        return {
          success: true,
          videoId,
          languageCode: preferred.languageCode || "unknown",
          languageName: preferred.name?.simpleText || "Unknown",
          content: captionText,
        };
      }
    } catch (e) {
      console.log("ytdl-core fallback failed", e.message);
    }

    // Last resort: youtubei.js transcript API
    console.log("Attempting youtubei.js fallback...");
    try {
      const { Innertube } = await import("youtubei.js");
      const yt = await Innertube.create({ locale: "en" });
      const transcript = await yt.getTranscript(videoId);
      if (transcript && transcript.length) {
        const captionText = transcript
          .map((entry) => entry.text)
          .join("\n")
          .trim();
        if (captionText.length > 0) {
          return {
            success: true,
            videoId,
            languageCode: transcript[0]?.language_code || "unknown",
            languageName: transcript[0]?.language || "Unknown",
            content: captionText,
          };
        }
      }
      console.log("youtubei.js returned no transcript entries");
    } catch (e) {
      console.log("youtubei.js fallback failed", e.message);
    }

    return {
      success: false,
      error: "Could not capture captions from timedtext API response",
    };
  } catch (error) {
    console.error("Error fetching captions:", error.message);
    return {
      success: false,
      error: error.message || "Failed to fetch captions",
    };
  } finally {
    if (browser) {
      await browser.close();
    }
  }
}

// Extract text from YouTube timedtext JSON3; fallback to raw
function extractCaptionText(body) {
  if (!body) return "";
  try {
    const parsed = JSON.parse(body);
    if (parsed?.events) {
      return parsed.events
        .map((event) => event.segs?.map((seg) => seg.utf8)?.join("") || "")
        .join("\n")
        .trim();
    }
  } catch (e) {
    // ignore parse errors
  }
  return body;
}

// API endpoint: GET /api/captions/:videoId
app.get("/api/captions/:videoId", async (req, res) => {
  const { videoId } = req.params;

  if (!videoId || !/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
    return res.status(400).json({ error: "Invalid video ID" });
  }

  const result = await fetchYouTubeCaption(videoId);
  res.json(result);
});

app.listen(PORT, () => {
  console.log(`YouTube Captions Backend running on http://localhost:${PORT}`);
  console.log(`Endpoint: GET /api/captions/:videoId`);
});
