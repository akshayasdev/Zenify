const express = require("express");

const router = express.Router();
const YT_FETCH_TIMEOUT_MS = 12000;
const emptyLibraryResponse = (source = "fallback", error = "") => ({
  items: [],
  nextPageToken: null,
  totalResults: 0,
  source,
  ...(error ? { error } : {})
});

const fetchWithTimeout = async (url, options = {}, timeoutMs = YT_FETCH_TIMEOUT_MS) => {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timeoutId);
  }
};

const toYoutubeSong = ({ videoId, title, artist, coverUrl }) => ({
  _id: `yt_${videoId}`,
  title: title || "Untitled",
  artist: artist || "YouTube",
  coverUrl: coverUrl || "",
  audioUrl: "",
  source: "youtube",
  youtubeVideoId: videoId,
  youtubeUrl: `https://www.youtube.com/watch?v=${videoId}`
});

const mapYouTubeApiItem = (item) => {
  const videoId = item?.id?.videoId;
  const snippet = item?.snippet || {};
  const coverUrl =
    snippet?.thumbnails?.high?.url ||
    snippet?.thumbnails?.medium?.url ||
    snippet?.thumbnails?.default?.url ||
    "";

  return toYoutubeSong({
    videoId,
    title: snippet.title,
    artist: snippet.channelTitle,
    coverUrl
  });
};

const collectVideoRenderers = (node, out = []) => {
  if (!node) return out;
  if (Array.isArray(node)) {
    node.forEach((child) => collectVideoRenderers(child, out));
    return out;
  }
  if (typeof node !== "object") return out;
  if (node.videoRenderer) out.push(node.videoRenderer);
  Object.keys(node).forEach((key) => collectVideoRenderers(node[key], out));
  return out;
};

const scrapeYouTubeSearch = async (query, maxResults) => {
  const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
  const page = await fetchWithTimeout(searchUrl, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36"
    }
  });

  if (!page.ok) {
    throw new Error(`YouTube page fetch failed (${page.status})`);
  }

  const html = await page.text();
  const marker = "var ytInitialData = ";
  const start = html.indexOf(marker);
  if (start === -1) {
    throw new Error("ytInitialData not found in YouTube response");
  }

  const afterMarker = html.slice(start + marker.length);
  const endToken = ";</script>";
  const end = afterMarker.indexOf(endToken);
  if (end === -1) {
    throw new Error("Unable to parse ytInitialData payload");
  }

  const jsonText = afterMarker.slice(0, end).trim();
  const initialData = JSON.parse(jsonText);
  const renderers = collectVideoRenderers(initialData, []);

  const seen = new Set();
  const items = [];

  for (const renderer of renderers) {
    const videoId = renderer?.videoId;
    if (!videoId || seen.has(videoId)) continue;
    seen.add(videoId);

    const title =
      renderer?.title?.runs?.[0]?.text ||
      renderer?.title?.simpleText ||
      "Untitled";
    const artist =
      renderer?.ownerText?.runs?.[0]?.text ||
      renderer?.longBylineText?.runs?.[0]?.text ||
      renderer?.shortBylineText?.runs?.[0]?.text ||
      "YouTube";
    const thumbs = renderer?.thumbnail?.thumbnails || [];
    const coverUrl = thumbs.length ? thumbs[thumbs.length - 1].url : "";

    items.push(
      toYoutubeSong({
        videoId,
        title,
        artist,
        coverUrl
      })
    );

    if (items.length >= maxResults) break;
  }

  return {
    items,
    nextPageToken: null,
    totalResults: items.length,
    source: "scrape"
  };
};

const fetchViaYouTubeDataApi = async ({ apiKey, query, pageToken, maxResults }) => {
  const url = new URL("https://www.googleapis.com/youtube/v3/search");
  url.searchParams.set("part", "snippet");
  url.searchParams.set("type", "video");
  url.searchParams.set("videoCategoryId", "10");
  url.searchParams.set("maxResults", String(maxResults));
  url.searchParams.set("q", query);
  url.searchParams.set("key", apiKey);
  if (pageToken) url.searchParams.set("pageToken", pageToken);

  const ytRes = await fetchWithTimeout(url.toString());
  const ytData = await ytRes.json().catch(() => ({}));
  if (!ytRes.ok) {
    throw new Error(ytData?.error?.message || `YouTube API failed (${ytRes.status})`);
  }

  const items = Array.isArray(ytData.items)
    ? ytData.items.filter((item) => item?.id?.videoId).map(mapYouTubeApiItem)
    : [];

  return {
    items,
    nextPageToken: ytData.nextPageToken || null,
    totalResults: ytData?.pageInfo?.totalResults || items.length,
    source: "api"
  };
};

router.get("/library", async (req, res) => {
  try {
    const apiKey = String(process.env.YOUTUBE_API_KEY || "").trim();
    const query = String(req.query.q || "music songs").trim();
    const pageToken = String(req.query.pageToken || "").trim();
    const maxResults = Math.min(Math.max(Number(req.query.maxResults || 50), 1), 50);
    let apiFallbackError = "";

    if (apiKey) {
      try {
        const apiData = await fetchViaYouTubeDataApi({
          apiKey,
          query,
          pageToken,
          maxResults
        });
        return res.json(apiData);
      } catch (err) {
        apiFallbackError = String(err?.message || "").trim();
        // fallback below
      }
    }

    try {
      const scraped = await scrapeYouTubeSearch(query, maxResults);
      return res.json(scraped);
    } catch (scrapeErr) {
      const message = String(
        scrapeErr?.message || apiFallbackError || "YouTube library unavailable"
      ).trim();
      return res.json(emptyLibraryResponse("fallback", message));
    }
  } catch (err) {
    return res.json(
      emptyLibraryResponse("fallback", String(err?.message || "YouTube library unavailable"))
    );
  }
});

module.exports = router;
