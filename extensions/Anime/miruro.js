/**
 * StrawVerse Extension - Miruro Scraper
 * Copyright (C) 2026 TheYogMehta
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program. If not, see <https://www.gnu.org/licenses/>.
 *
 * DISCLAIMER: This extension is intended for research, educational,
 * and developer testing purposes only.
 */

const baseUrl = "https://miruro.cx";

const MIRURO_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Safari/537.36",
  Referer: `${baseUrl}/`,
};

// Cursor cache for /search/__data.json pagination keyed by filter signature
const cursorCache = new Map();

function decodeDevalue(data) {
  if (!Array.isArray(data) || data.length === 0) return data;
  const memo = new Map();
  const visiting = new Set();

  function resolve(idx) {
    if (typeof idx !== "number" || idx < 0 || idx >= data.length) return idx;
    if (memo.has(idx)) return memo.get(idx);
    if (visiting.has(idx)) return null;
    visiting.add(idx);

    const val = data[idx];
    let out = val;
    if (Array.isArray(val)) {
      if (val.length >= 2 && val[0] === "Promise") {
        out = { __promise: resolve(val[1]) };
      } else {
        out = val.map((item) => resolve(item));
      }
    } else if (val && typeof val === "object") {
      out = {};
      for (const [k, v] of Object.entries(val)) {
        out[k] = resolve(v);
      }
    }

    visiting.delete(idx);
    memo.set(idx, out);
    return out;
  }

  return resolve(0);
}

function resolvePromises(obj, chunks) {
  if (!obj || typeof obj !== "object") return obj;
  if (Array.isArray(obj)) {
    return obj.map((item) => resolvePromises(item, chunks));
  }
  if (obj.__promise !== undefined && chunks.has(obj.__promise)) {
    return resolvePromises(chunks.get(obj.__promise), chunks);
  }
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    out[k] = resolvePromises(v, chunks);
  }
  return out;
}

function buildDataUrl(rawPath) {
  const [pathname, query] = String(rawPath).split("?");
  const cleanPath = pathname.endsWith("/__data.json")
    ? pathname
    : `${pathname.replace(/\/$/, "")}/__data.json`;
  return `${baseUrl}${cleanPath}${query ? `?${query}` : ""}`;
}

async function fetchSvelteData(pathWithQuery, depth = 0) {
  if (depth > 4) throw new Error("Too many SvelteKit redirects");
  const url = buildDataUrl(pathWithQuery);
  const res = await global.axios.get(url, {
    headers: MIRURO_HEADERS,
    responseType: "text",
    timeout: 12000,
  });

  const text =
    typeof res.data === "string" ? res.data : JSON.stringify(res.data);
  const lines = text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    throw new Error("Empty response from Miruro");
  }

  const first = JSON.parse(lines[0]);
  if (first.type === "redirect" && first.location) {
    return fetchSvelteData(first.location, depth + 1);
  }

  if (!first.nodes || !Array.isArray(first.nodes)) {
    throw new Error(first.message || "Unexpected Miruro response");
  }

  const chunks = new Map();
  for (let i = 1; i < lines.length; i++) {
    try {
      const chunk = JSON.parse(lines[i]);
      if (chunk && chunk.type === "chunk" && chunk.id !== undefined) {
        chunks.set(chunk.id, decodeDevalue(chunk.data));
      }
    } catch (_) {}
  }

  const nodeData = first.nodes[1]?.data || first.nodes[0]?.data;
  const decoded = decodeDevalue(nodeData);
  return resolvePromises(decoded, chunks);
}

function pickTitle(titleObj, fallback = "Unknown") {
  if (!titleObj) return fallback;
  if (typeof titleObj === "string") return titleObj;
  return titleObj.english || titleObj.romaji || titleObj.native || fallback;
}

function mapMediaItem(item) {
  if (!item || !item.id) return null;
  const malRaw = item.external_ids?.mal?.[0];
  const malid = malRaw ? parseInt(malRaw, 10) : null;
  return {
    id: item.id,
    title: pickTitle(item.title, item.id),
    image: item.cover_url || item.banner_url || null,
    malid: !isNaN(malid) ? malid : undefined,
  };
}

function buildSearchQuery(filters = {}, cursor = "") {
  const params = new URLSearchParams();
  if (filters.keyword) params.set("q", String(filters.keyword));
  if (filters.genre) {
    const g = Array.isArray(filters.genre)
      ? filters.genre.join(",")
      : String(filters.genre);
    if (g) params.set("genres", g);
  }
  if (filters.status) params.set("status", String(filters.status));
  if (filters.type) params.set("format", String(filters.type));
  if (cursor) params.set("cursor", cursor);
  const qs = params.toString();
  return `/search${qs ? `?${qs}` : ""}`;
}

async function fetchRecentEpisodes(filters = {}) {
  try {
    const page = Math.max(1, parseInt(filters?.page || 1, 10) || 1);
    const sig = JSON.stringify({
      k: filters?.keyword || "",
      g: filters?.genre || "",
      s: filters?.status || "",
      t: filters?.type || "",
    });

    let cursor = "";
    if (page > 1) {
      cursor = cursorCache.get(`${sig}:${page}`) || "";
      if (!cursor) {
        return {
          currentPage: page,
          hasNextPage: false,
          totalPages: page,
          results: [],
        };
      }
    }

    const data = await fetchSvelteData(buildSearchQuery(filters, cursor));
    const results = (data?.items || []).map(mapMediaItem).filter(Boolean);
    const hasNextPage = Boolean(data?.hasMore && data?.nextCursor);

    if (hasNextPage && data.nextCursor) {
      cursorCache.set(`${sig}:${page + 1}`, data.nextCursor);
    }

    return {
      currentPage: page,
      hasNextPage,
      totalPages: hasNextPage ? page + 1 : page,
      results,
    };
  } catch (err) {
    throw new Error(err.message);
  }
}

async function SearchAnime(query, page = 1, filters = {}) {
  try {
    return await fetchRecentEpisodes({
      ...filters,
      keyword: query || filters?.keyword || "",
      page,
    });
  } catch (err) {
    throw new Error(err.message);
  }
}

function normalizeStatus(status) {
  const s = String(status || "").toUpperCase();
  if (s === "RELEASING") return "Ongoing";
  if (s === "FINISHED") return "Completed";
  if (s === "NOT_YET_RELEASED") return "Upcoming";
  if (s === "CANCELLED") return "Cancelled";
  if (s === "HIATUS") return "Hiatus";
  return status || "Unknown";
}

async function AnimeInfo(id) {
  try {
    const data = await fetchSvelteData(`/info/${encodeURIComponent(id)}`);
    const detail = data?.detail || {};
    const malRaw = detail.external_ids?.mal?.[0];
    const malid = malRaw ? parseInt(malRaw, 10) : null;

    const hasDub = Boolean(detail.episode_counts?.dub > 0);
    const hasSub = Boolean((detail.episode_counts?.sub ?? 1) > 0);

    return {
      id,
      title: pickTitle(detail.title, id),
      image: detail.cover_url || detail.banner_url || null,
      description: detail.description || "",
      genres: Array.isArray(detail.genres) ? detail.genres : [],
      status: normalizeStatus(detail.status),
      type: detail.format || "TV",
      episodes: detail.episode_count || undefined,
      hasSub,
      hasDub,
      subOrDub: hasDub ? "both" : "sub",
      season: detail.season || undefined,
      year: detail.season_year || undefined,
      studio: Array.isArray(detail.studios)
        ? detail.studios.find((s) => s?.is_main)?.name ||
          detail.studios[0]?.name ||
          (typeof detail.studios[0] === "string"
            ? detail.studios[0]
            : undefined)
        : undefined,
      duration: detail.episode_duration_minutes
        ? `${detail.episode_duration_minutes}m`
        : undefined,
      aired: detail.started_on || undefined,
      malid: !isNaN(malid) ? malid : undefined,
      aniSearch:
        !isNaN(malid) && malid
          ? `https://myanimelist.net/anime/${malid}`
          : undefined,
    };
  } catch (err) {
    console.error("Error fetching AnimeInfo from Miruro:", err.message);
    throw err;
  }
}

async function fetchEpisode(id, page = 1) {
  try {
    const data = await fetchSvelteData(`/watch/${encodeURIComponent(id)}`);
    const rawEpisodes = data?.episodesData?.episodes || [];
    const tracks = data?.sourcesData?.tracks || [];
    const hasSsub = tracks.some((t) => t.track === "ssub");
    const hasSubTrack = tracks.some((t) => t.track === "sub");
    const hasDub = tracks.some((t) => t.track === "dub");
    const hasSub = hasSsub || hasSubTrack || tracks.length === 0;
    const hasHsub = hasSsub && hasSubTrack;

    const episodes = rawEpisodes.map((ep, idx) => {
      const epNum = ep.number ?? idx + 1;
      return {
        id: `${id}|${epNum}`,
        number: epNum,
        episode: epNum,
        title: ep.title || `Episode ${epNum}`,
        image: ep.image || null,
        isFiller: Boolean(ep.filler),
        hasSub,
        hasDub,
        hasHsub,
        langs: ["play"],
      };
    });

    return {
      episodes,
      totalPages: 1,
      total: episodes.length,
      currentPage: 1,
    };
  } catch (err) {
    console.error("Error fetching episodes from Miruro:", err.message);
    return { episodes: [], totalPages: 0, total: 0, currentPage: page };
  }
}

function formatMiruroServerName(providerName, rawServer, mappedType) {
  const prov = String(providerName || "Server").replace(/^\w/, (c) =>
    c.toUpperCase(),
  );
  let srv = String(rawServer || "Stream")
    .replace(/^[0-9a-f]{12,}-/i, "")
    .replace(/-direct(?:-\d+)?$/i, "")
    .replace(/-\d+(?:-\d+)?$/, "");
  srv = srv.replace(/^\w/, (c) => c.toUpperCase());
  const badge =
    mappedType === "dub" ? " [Dub]" : mappedType === "hsub" ? " [Hardsub]" : "";
  return `${prov} · ${srv}${badge}`;
}

async function fetchEpisodeSources(episodeIdStr, category = null) {
  try {
    const [animeId, rawEp] = String(episodeIdStr).split("|");
    const epNum = rawEp || "1";
    const data = await fetchSvelteData(
      `/watch/${encodeURIComponent(animeId)}?ep=${encodeURIComponent(epNum)}`,
    );

    const tracks = data?.sourcesData?.tracks || [];
    const requestedCat = category ? String(category).toLowerCase() : null;
    const sources = [];
    const allSubtitles = [];
    let intro = null;
    let outro = null;

    for (const trackObj of tracks) {
      const rawTrack = String(trackObj.track || "sub").toLowerCase();
      const mappedType =
        rawTrack === "dub" ? "dub" : rawTrack === "sub" ? "hsub" : "sub";

      if (requestedCat && requestedCat !== "play") {
        if (requestedCat === "dub" && mappedType !== "dub") continue;
        if (
          (requestedCat === "sub" || requestedCat === "softsub") &&
          rawTrack !== "ssub" &&
          rawTrack !== "sub"
        ) {
          continue;
        }
        if (
          (requestedCat === "hsub" || requestedCat === "hardsub") &&
          rawTrack !== "sub"
        ) {
          continue;
        }
      }

      for (const prov of trackObj.providers || []) {
        if (!intro && Array.isArray(prov.skipTimes)) {
          const introObj = prov.skipTimes.find((s) => s.kind === "intro");
          const outroObj = prov.skipTimes.find((s) => s.kind === "outro");
          if (introObj) {
            intro = { start: introObj.start, end: introObj.end };
          }
          if (outroObj) {
            outro = { start: outroObj.start, end: outroObj.end };
          }
        }

        const provSubsRaw = Array.isArray(prov.subtitles) ? prov.subtitles : [];
        const provSubs = provSubsRaw
          .filter((s) => s && (s.file || s.url))
          .map((s) => {
            const subUrl = s.file || s.url;
            const firstHeaders = prov.servers?.[0]?.headers || {
              Origin: "https://ultracloud.cc",
              Referer: "https://ultracloud.cc/",
            };
            try {
              const subHost = new URL(subUrl).hostname;
              if (typeof global.registerSubrequestHeaders === "function") {
                global.registerSubrequestHeaders(subHost, firstHeaders);
              }
            } catch (_) {}
            return {
              url: subUrl,
              lang: s.label || s.lang || s.language || "English",
            };
          });

        for (const sub of provSubs) {
          const langKey = (sub.lang || "").trim().toLowerCase();
          if (
            langKey &&
            !allSubtitles.some(
              (x) => (x.lang || "").trim().toLowerCase() === langKey,
            )
          ) {
            allSubtitles.push(sub);
          }
        }

        for (const srv of prov.servers || []) {
          const srvHeaders = srv.headers || {
            Origin: "https://ultracloud.cc",
            Referer: "https://ultracloud.cc/",
          };

          const srvSubs = (srv.subtitles || [])
            .filter((s) => s && (s.file || s.url))
            .map((s) => {
              const subUrl = s.file || s.url;
              try {
                const subHost = new URL(subUrl).hostname;
                if (typeof global.registerSubrequestHeaders === "function") {
                  global.registerSubrequestHeaders(subHost, srvHeaders);
                }
              } catch (_) {}
              return {
                url: subUrl,
                lang: s.label || s.lang || s.language || "English",
              };
            });

          const subs = srvSubs.length > 0 ? srvSubs : provSubs;
          for (const sub of srvSubs) {
            const langKey = (sub.lang || "").trim().toLowerCase();
            if (
              langKey &&
              !allSubtitles.some(
                (x) => (x.lang || "").trim().toLowerCase() === langKey,
              )
            ) {
              allSubtitles.push(sub);
            }
          }

          for (const st of srv.streams || []) {
            if (!st?.url) continue;
            try {
              const cdnDomain = new URL(st.url).hostname;
              if (typeof global.registerSubrequestHeaders === "function") {
                global.registerSubrequestHeaders(cdnDomain, srvHeaders);
              }
              if (
                typeof global.setDynamicReferer === "function" &&
                srvHeaders.Referer
              ) {
                global.setDynamicReferer(cdnDomain, srvHeaders.Referer);
              }
            } catch (_) {}

            const cleanName = formatMiruroServerName(
              prov.provider,
              srv.server,
              mappedType,
            );
            sources.push({
              url: st.url,
              isM3U8: st.format === "hls" || st.url.includes(".m3u8"),
              quality: st.quality || st.resolution || cleanName,
              name: cleanName,
              lang: mappedType,
              type: mappedType,
              isDub: mappedType === "dub",
              isSub: mappedType === "sub",
              isHsub: mappedType === "hsub",
              headers: srvHeaders,
              subtitles: subs,
            });
          }
        }
      }
    }

    const result = {
      sources,
      subtitles: allSubtitles,
    };
    if (intro) result.intro = intro;
    if (outro) result.outro = outro;
    return result;
  } catch (err) {
    console.error("Error fetching sources from Miruro:", err.message);
    return { sources: [], subtitles: [] };
  }
}

module.exports = {
  name: "miruro",
  version: "1.0.0",
  baseUrl,
  headerRules: [
    {
      match: ["miruro.cx"],
      headers: MIRURO_HEADERS,
    },
    {
      match: ["ultracloud.cc"],
      headers: {
        Origin: "https://ultracloud.cc",
        Referer: "https://ultracloud.cc/",
      },
    },
  ],
  MappingRules: [
    {
      source: "info",
      fields: [
        "title",
        "image",
        "type",
        "description",
        "genres",
        "status",
        "season",
        "year",
        "episodes",
        "aired",
        "studio",
        "duration",
        "malid",
      ],
      extractMalId: (info) => {
        if (!info) return null;
        if (info.malid) return info.malid;
        if (typeof info.aniSearch === "string") {
          const match = info.aniSearch.match(/myanimelist\.net\/anime\/(\d+)/i);
          if (match) return parseInt(match[1], 10);
        }
        return null;
      },
    },
  ],
  SearchAnime,
  AnimeInfo,
  fetchEpisodeSources,
  fetchRecentEpisodes,
  fetchEpisode,
  filters: {
    genre: {
      label: "Genre",
      options: {
        All: "",
        Action: "Action",
        Adventure: "Adventure",
        Comedy: "Comedy",
        Drama: "Drama",
        Fantasy: "Fantasy",
        Horror: "Horror",
        Mystery: "Mystery",
        Psychological: "Psychological",
        Romance: "Romance",
        "Sci-Fi": "Sci-Fi",
        "Slice of Life": "Slice of Life",
        Sports: "Sports",
        Supernatural: "Supernatural",
        Thriller: "Thriller",
      },
    },
    status: {
      label: "Status",
      options: {
        All: "",
        Ongoing: "RELEASING",
        Completed: "FINISHED",
        Upcoming: "NOT_YET_RELEASED",
      },
    },
    type: {
      label: "Type",
      options: {
        All: "",
        TV: "TV",
        Movie: "MOVIE",
        OVA: "OVA",
        ONA: "ONA",
        Special: "SPECIAL",
      },
    },
  },
};
