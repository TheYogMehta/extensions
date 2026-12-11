/**
 * StrawVerse Extension - Comix Scraper
 * Copyright (C) 2026 TheYogMehta
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * DISCLAIMER: This extension is intended for research, educational,
 * and developer testing purposes only.
 */

const axios = require("axios");
const cheerio = require("cheerio");

const baseUrl = "https://comix.li";

let apicoreCache = null;
let apicoreCacheTime = 0;
const CACHE_TTL = 10 * 60 * 1000;

function decryptComixData(core, payload) {
  if (!payload || !core?.fk) return payload;
  const decrypt = core.fk.Xi || core.fk.ij;
  if (typeof decrypt === "function") {
    try {
      return decrypt(payload);
    } catch (_) {}
  }
  for (const [k, fn] of Object.entries(core.fk)) {
    if (k !== "WV" && typeof fn === "function") {
      try {
        const res = fn(payload);
        if (res && typeof res === "object") return res;
      } catch (_) {}
    }
  }
  return payload;
}

async function getComixCore() {
  const now = Date.now();
  if (apicoreCache && now - apicoreCacheTime < CACHE_TTL) {
    return apicoreCache;
  }

  const client = global.axios || axios;
  const browseRes = await client.get(`${baseUrl}/browse`, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
    },
  });

  const mainMatch = browseRes.data.match(/src="([^"]*main-[^"]*\.js)"/);
  if (!mainMatch) {
    throw new Error("Could not find main bundle script on comix.to");
  }
  const mainUrl = new URL(mainMatch[1], baseUrl).href;

  const mainRes = await client.get(mainUrl, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
    },
  });

  const apicoreMatch = mainRes.data.match(
    /(?:from\s*|import\s*|["\x27])(\.?[^"\x27]*apicore-[^"\x27]*\.js)["\x27]/i,
  );
  if (!apicoreMatch) {
    throw new Error("Could not find apicore bundle script on comix.to");
  }
  const apicoreUrl = new URL(apicoreMatch[1], mainUrl).href;

  const apicoreRes = await client.get(apicoreUrl, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
    },
  });

  let js = apicoreRes.data;
  const importMatch = js.match(
    /import\{n as (\w+),r as (\w+),t as (\w+)\}from"[^"]+";/,
  );
  if (importMatch) {
    const [full, nName, rName, tName] = importMatch;
    const helperCode = `
var Gq=Object.create,Hq=Object.defineProperty,Iq=Object.getOwnPropertyDescriptor,Jq=Object.getOwnPropertyNames,Kq=Object.getPrototypeOf,Lq=Object.prototype.hasOwnProperty;
var ${tName}=(a,b)=>()=>(b||(a((b={"exports":{}}).exports,b),a=null),b.exports);
var ${nName}=(a,b)=>{let c={};for(var d in a)Hq(c,d,{"get":a[d],"enumerable":!0});return b||Hq(c,Symbol.toStringTag,{"value":"Module"}),c};
var ${rName}=(a,b,c)=>(c=null!=a?Gq(Kq(a)):{},((a,b,c,d)=>{if(b&&"object"==typeof b||"function"==typeof b)for(var h,e=Jq(b),f=0,g=e.length;f<g;f++)h=e[f],Lq.call(a,h)||h===c||Hq(a,h,{"get":(a=>b[a]).bind(null,h),"enumerable":!(d=Iq(b,h))||d.enumerable});return a})(!b&&a&&a.__esModule?c:Hq(c,"default",{"value":a,"enumerable":!0}),a));
`;
    js = js.replace(full, helperCode);
  }
  js = js.replace(/export\{[^}]+\};?$/, "\nreturn { ql, fk };");

  const mockStorage = {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
  };
  const mockWindow = {
    location: {
      host: "comix.li",
      hostname: "comix.li",
      href: "https://comix.li/browse",
    },
    addEventListener: () => {},
    removeEventListener: () => {},
    localStorage: mockStorage,
    sessionStorage: mockStorage,
  };
  const mockDocument = {
    addEventListener: () => {},
    removeEventListener: () => {},
    getElementsByTagName: () => [],
  };
  const mockNavigator = {
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
  };
  const btoa = (s) => Buffer.from(s, "binary").toString("base64");
  const atob = (s) => Buffer.from(s, "base64").toString("binary");
  class CustomEvent {}

  const runner = new Function(
    "window",
    "document",
    "navigator",
    "btoa",
    "atob",
    "CustomEvent",
    "localStorage",
    "sessionStorage",
    "setInterval",
    "clearInterval",
    "setTimeout",
    "clearTimeout",
    js,
  );

  const resCore = runner(
    mockWindow,
    mockDocument,
    mockNavigator,
    btoa,
    atob,
    CustomEvent,
    mockStorage,
    mockStorage,
    () => {},
    () => {},
    () => {},
    () => {},
  );

  apicoreCache = {
    ql: resCore.ql,
    fk: resCore.fk,
  };
  apicoreCacheTime = now;
  return apicoreCache;
}

let comixWin = null;
let comixWinIdleTimer = null;
let comixWinReadyPromise = null;

function scheduleComixWinCleanup() {
  if (comixWinIdleTimer) clearTimeout(comixWinIdleTimer);
  comixWinIdleTimer = setTimeout(() => {
    if (comixWin && !comixWin.isDestroyed()) {
      comixWin.destroy();
    }
    comixWin = null;
    comixWinReadyPromise = null;
  }, 60000);
}

async function getComixBrowserWindow() {
  let BrowserWindow = null;
  try {
    BrowserWindow = require("electron").BrowserWindow;
  } catch (_) {}
  if (!BrowserWindow) return null;

  if (comixWin && !comixWin.isDestroyed() && comixWinReadyPromise) {
    scheduleComixWinCleanup();
    return comixWinReadyPromise;
  }

  comixWinReadyPromise = (async () => {
    comixWin = new BrowserWindow({
      show: false,
      width: 800,
      height: 600,
      webPreferences: {
        offscreen: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    await comixWin.loadURL(`${baseUrl}/browse`, {
      userAgent:
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
    });
    await comixWin.webContents.executeJavaScript(`
      (async () => {
        if (window.__comixApiReady) return true;
        const link = document.querySelector('link[rel="modulepreload"][href*="secure-"]');
        if (!link) throw new Error("secure module not found");
        const mod = await import(link.href);
        let reqHook = null, resHook = null;
        const mockAx = {
          interceptors: {
            request: { use: (f) => { reqHook = f; } },
            response: { use: (f) => { resHook = f; } },
          },
        };
        mod.r(mockAx, () => {});
        window.__comixReq = async (apiPath, queryStr) => {
          let cfg = {
            method: "get",
            baseURL: location.origin + "/api/v1",
            url: apiPath + (queryStr ? "?" + queryStr : ""),
            params: {},
            headers: {},
          };
          if (reqHook) cfg = await reqHook(cfg);
          const u = new URL(cfg.url, cfg.baseURL);
          for (const [k, v] of Object.entries(cfg.params || {})) {
            if (v !== undefined && v !== null) u.searchParams.set(k, v);
          }
          const resp = await fetch(u.toString(), {
            headers: {
              accept: "application/json",
              "x-requested-with": "XMLHttpRequest",
              ...(cfg.headers || {}),
            },
          });
          const data = await resp.json();
          const fakeRes = { data, headers: { "x-enc": resp.headers.get("x-enc") || "" }, status: resp.status, config: cfg };
          const out = resHook ? await resHook(fakeRes) : fakeRes;
          return out.data;
        };
        window.__comixApiReady = true;
        return true;
      })();
    `);
    scheduleComixWinCleanup();
    return comixWin;
  })();

  try {
    return await comixWinReadyPromise;
  } catch (err) {
    comixWinReadyPromise = null;
    if (comixWin && !comixWin.isDestroyed()) comixWin.destroy();
    comixWin = null;
    throw err;
  }
}

async function requestComixApi(
  apiPath,
  params = {},
  referer = `${baseUrl}/browse`,
) {
  const qs = new URLSearchParams();
  function appendParam(prefix, value) {
    if (value === null || value === undefined) return;
    if (Array.isArray(value)) {
      for (const item of value) qs.append(`${prefix}[]`, item);
    } else if (typeof value === "object") {
      for (const k of Object.keys(value))
        appendParam(`${prefix}[${k}]`, value[k]);
    } else {
      qs.append(prefix, typeof value === "string" ? value.trim() : value);
    }
  }
  for (const k of Object.keys(params)) {
    if (k === "_") continue;
    appendParam(k, params[k]);
  }
  const queryStr = qs.toString();

  const win = await getComixBrowserWindow().catch(() => null);
  if (win && !win.isDestroyed()) {
    scheduleComixWinCleanup();
    return await win.webContents.executeJavaScript(
      `window.__comixReq(${JSON.stringify(apiPath)}, ${JSON.stringify(queryStr)})`,
    );
  }

  const client = global.axios || axios;
  let core = await getComixCore();

  const cleanParams = {};
  for (const k of Object.keys(params)) {
    if (typeof params[k] === "string") {
      cleanParams[k] = params[k].trim();
    } else {
      cleanParams[k] = params[k];
    }
  }

  const makeReq = async () => {
    const token = core.ql(apiPath, cleanParams);
    const qs = new URLSearchParams();

    function appendParam(prefix, value) {
      if (value === null || value === undefined) return;
      if (Array.isArray(value)) {
        for (const item of value) {
          qs.append(`${prefix}[]`, item);
        }
      } else if (typeof value === "object") {
        for (const k of Object.keys(value)) {
          appendParam(`${prefix}[${k}]`, value[k]);
        }
      } else {
        qs.append(prefix, value);
      }
    }

    for (const k of Object.keys(cleanParams)) {
      if (k === "_") continue;
      appendParam(k, cleanParams[k]);
    }
    if (token) {
      qs.append("_", token);
    }

    const queryStr = qs.toString();
    const url = `${baseUrl}/api/v1${apiPath}${queryStr ? `?${queryStr}` : ""}`;

    const headers = {
      accept: "application/json",
      "accept-language": "en-US,en;q=0.9",
      "cache-control": "no-cache",
      pragma: "no-cache",
      priority: "u=1, i",
      "x-requested-with": "XMLHttpRequest",
      "x-rt": "0",
      referer: referer,
      "user-agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
    };

    const res = await client.get(url, { headers, skipBypass: true });
    let resData = res.data;
    if (
      res.headers?.["x-enc"] === "2" ||
      (resData &&
        typeof resData === "object" &&
        resData.e &&
        typeof resData.e === "string")
    ) {
      const encrypted = resData.e || resData;
      const decrypted = decryptComixData(core, encrypted);
      if (decrypted) resData = decrypted;
    }
    return resData;
  };

  try {
    return await makeReq();
  } catch (err) {
    if (err.response?.status === 403) {
      const errData = err.response.data;
      if (
        errData?.error === "captcha_required" &&
        typeof global.cloudflarebypass === "function"
      ) {
        const challengePath = errData.challenge || "/@waf/challenge";
        const challengeUrl = new URL(challengePath, baseUrl).href;
        console.log(
          `[Comix] Captcha required, opening challenge: ${challengeUrl}`,
        );
        try {
          await global.cloudflarebypass(challengeUrl, true, baseUrl);
          return await makeReq();
        } catch (_) {}
      }
      apicoreCache = null;
      try {
        core = await getComixCore();
        return await makeReq();
      } catch (retryErr) {
        throw retryErr;
      }
    }
    throw err;
  }
}

function buildComixFilterParams(
  filters = {},
  defaultOrder = { chapter_updated_at: "desc" },
) {
  const params = {};
  if (
    filters?.sort &&
    typeof filters.sort === "string" &&
    filters.sort.includes(":")
  ) {
    const [k, dir] = filters.sort.split(":");
    params.order = { [k]: dir || "desc" };
  } else {
    params.order = defaultOrder;
  }
  if (filters?.genre) params.genres = [Number(filters.genre)];
  if (filters?.status) params.statuses = [filters.status];
  if (filters?.type) params.types = [filters.type];
  return params;
}

async function latestManga(page = 1, filters = {}) {
  try {
    const filterParams = buildComixFilterParams(filters, {
      chapter_updated_at: "desc",
    });
    const data = await requestComixApi(
      "/manga",
      {
        ...filterParams,
        page: page,
        limit: 28,
      },
      `${baseUrl}/browse`,
    );

    const items = data?.result?.items || data?.items || [];
    const results = items.map((item) => {
      const slug = (item.title || "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
      const id = item.url
        ? item.url.replace(/^\/title\//, "")
        : `${item.hid || item.id}-${slug}`;
      let image = item.poster?.medium || item.poster?.large || null;
      if (image && image.startsWith("/")) {
        image = `${baseUrl}${image}`;
      }
      return {
        id: id,
        title: item.title,
        image: image || null,
      };
    });

    return {
      current_page: page,
      hasNextPage: data?.result?.meta?.hasNext ?? results.length > 0,
      results: results,
    };
  } catch (err) {
    const client = global.axios || axios;
    const { data } = await client.get(`${baseUrl}/`);
    const $ = cheerio.load(data);
    const raw = $("#initial-data").html();
    if (!raw) return { current_page: page, hasNextPage: false, results: [] };

    const parsed = JSON.parse(raw);
    let items = [];

    for (const k of Object.keys(parsed.queries || {})) {
      if (
        k.includes('"manga"') &&
        (k.includes('"list"') || k.includes('"top"'))
      ) {
        const q = parsed.queries[k];
        const list = Array.isArray(q) ? q : q.items || q.data || [];
        if (Array.isArray(list) && list.length > 0) {
          items = list;
          break;
        }
      }
    }

    const results = items.map((item) => {
      const slug = (item.title || "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
      const id = `${item.hid || item.id}-${slug}`;
      let image = item.poster?.medium || item.poster?.large || null;
      if (image && image.startsWith("/")) {
        image = `${baseUrl}${image}`;
      }
      return {
        id: id,
        title: item.title,
        image: image || null,
      };
    });

    return {
      current_page: page,
      hasNextPage: results.length > 0,
      results: results,
    };
  }
}

async function searchManga(query, page = 1, filters = {}) {
  try {
    const cleanQuery =
      typeof query === "string" ? query.trim().replace(/\s+/g, " ") : "";
    if (!cleanQuery) return latestManga(page, filters);

    const filterParams = buildComixFilterParams(filters, {
      relevance: "desc",
    });
    const data = await requestComixApi(
      "/manga",
      {
        ...filterParams,
        page: page,
        limit: 28,
        content_rating: ["safe", "suggestive"],
        keyword: cleanQuery,
      },
      `${baseUrl}/browse?q=${encodeURIComponent(cleanQuery)}&sort=relevance:desc`,
    );

    const items = data?.result?.items || data?.items || [];
    const results = items.map((item) => {
      const slug = (item.title || "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
      const id = item.url
        ? item.url.replace(/^\/title\//, "")
        : `${item.hid || item.id}-${slug}`;
      let image = item.poster?.medium || item.poster?.large || null;
      if (image && image.startsWith("/")) {
        image = `${baseUrl}${image}`;
      }
      return {
        id: id,
        title: item.title,
        image: image || null,
      };
    });

    return {
      current_page: page,
      hasNextPage: data?.result?.meta?.hasNext ?? results.length > 0,
      results: results,
    };
  } catch (err) {
    throw err;
  }
}

async function fetchMangaInfo(mangaId) {
  try {
    if (mangaId.startsWith("md-")) {
      const realId = mangaId.replace("md-", "");
      const { data } = await (global.axios || axios).get(
        `https://api.mangadex.org/manga/${realId}?includes[]=cover_art&includes[]=author`,
        {
          headers: {
            "User-Agent":
              "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
          },
        },
      );
      const m = data?.data;
      const titleObj = m?.attributes?.title || {};
      const title = titleObj.en || Object.values(titleObj)[0] || "";
      const description = m?.attributes?.description?.en || "";
      const rels = m?.relationships || [];
      const fileName = rels.find((r) => r.type === "cover_art")?.attributes
        ?.fileName;
      const image = fileName
        ? `https://uploads.mangadex.org/covers/${realId}/${fileName}`
        : null;
      const author =
        rels.find((r) => r.type === "author")?.attributes?.name || "";
      const genres = (m?.attributes?.tags || [])
        .map((t) => t.attributes?.name?.en)
        .filter(Boolean);

      return {
        id: mangaId,
        title,
        image,
        description,
        genres,
        author,
        type: "Manga",
        released: String(m?.attributes?.year || ""),
        year: m?.attributes?.year ? parseInt(m.attributes.year, 10) : null,
        status: m?.attributes?.status || "Ongoing",
      };
    }

    const hid = mangaId.includes("-") ? mangaId.split("-")[0] : mangaId;
    try {
      const data = await requestComixApi(
        `/manga/${hid}`,
        {},
        `${baseUrl}/title/${mangaId}`,
      );
      const detail = data?.result || data;
      if (detail && detail.title) {
        let image = detail.poster?.large || detail.poster?.medium || null;
        if (image && image.startsWith("/")) {
          image = `${baseUrl}${image}`;
        }
        const genres = (detail.genres || []).map(
          (g) => g.name || g.label || g.title || g,
        );
        const authors = (detail.authors || [])
          .map((a) => a.title || a.name || a.label || a)
          .join(", ");

        return {
          id: mangaId,
          title: detail.title || "",
          image: image,
          description: detail.synopsis || "",
          genres: genres,
          author: authors,
          type: detail.type || "Comic",
          released: detail.year ? String(detail.year) : "",
          year: detail.year ? parseInt(detail.year, 10) : null,
          status: detail.status || "Ongoing",
        };
      }
    } catch (_) {}

    const { data } = await (global.axios || axios).get(
      `${baseUrl}/title/${mangaId}`,
    );
    const $ = cheerio.load(data);
    const raw = $("#initial-data").html();
    if (!raw) throw new Error("Manga not found");

    const parsed = JSON.parse(raw);
    let detail = null;
    for (const k of Object.keys(parsed.queries || {})) {
      if (k.includes('"manga"') && k.includes('"detail"')) {
        detail = parsed.queries[k];
        break;
      }
    }

    if (!detail) throw new Error("Manga detail not found");

    let image = detail.poster?.large || detail.poster?.medium || null;
    if (image && image.startsWith("/")) {
      image = `${baseUrl}${image}`;
    }

    const genres = (detail.genres || []).map((g) => g.title || g.name || g);
    const authors = (detail.authors || [])
      .map((a) => a.title || a.name || a.label || a)
      .join(", ");

    return {
      id: mangaId,
      title: detail.title || "",
      image: image,
      description: detail.synopsis || "",
      genres: genres,
      author: authors,
      type: detail.type || "Comic",
      released: detail.year ? String(detail.year) : "",
      year: detail.year ? parseInt(detail.year, 10) : null,
      status: detail.status || "Ongoing",
    };
  } catch (err) {
    throw err;
  }
}

async function fetchChapters(mangaId, page = 1) {
  try {
    if (mangaId.startsWith("md-")) {
      const realId = mangaId.replace("md-", "");
      const { data } = await (global.axios || axios).get(
        `https://api.mangadex.org/manga/${realId}/feed?translatedLanguage[]=en&order[chapter]=desc&limit=500`,
        {
          headers: {
            "User-Agent":
              "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
          },
        },
      );
      const chapters = (data?.data || []).map((ch) => ({
        id: `mdch-${ch.id}`,
        number: parseFloat(ch.attributes?.chapter) || 0,
      }));

      return {
        TotalPages: 1,
        total: chapters.length,
        Chapters: chapters,
      };
    }

    const hid = mangaId.includes("-") ? mangaId.split("-")[0] : mangaId;
    const targetPage = page ? parseInt(page, 10) : 1;

    try {
      const data = await requestComixApi(
        `/manga/${hid}/chapters`,
        { limit: 100, page: targetPage },
        `${baseUrl}/title/${mangaId}`,
      );
      const result = data?.result || data;
      const items = result?.items || [];
      if (items.length > 0) {
        const en = items.filter((c) => !c.language || c.language === "en");
        const list = en.length > 0 ? en : items;
        const chapters = list.map((ch) => ({
          id: String(ch.id),
          number: parseFloat(ch.number) || 0,
          title: ch.name || (ch.number ? `Chapter ${ch.number}` : ""),
        }));

        return {
          TotalPages: result?.meta?.lastPage || 1,
          total: result?.meta?.total || chapters.length,
          Chapters: chapters,
        };
      }
    } catch (_) {}

    // Fallback to MangaDex if comix chapters endpoint is unavailable/captcha-blocked
    let mdId = null;
    try {
      const { data } = await (global.axios || axios).get(
        `${baseUrl}/title/${mangaId}`,
      );
      const $ = cheerio.load(data);
      const raw = $("#initial-data").html();
      if (raw) {
        const parsed = JSON.parse(raw);
        for (const k of Object.keys(parsed.queries || {})) {
          if (k.includes('"manga"') && k.includes('"detail"')) {
            const detail = parsed.queries[k];
            const mdUrl = detail.links?.md;
            if (mdUrl && mdUrl.includes("/title/")) {
              mdId = mdUrl.split("/title/")[1].split("/")[0];
            }
            break;
          }
        }
      }
    } catch (_) {}

    if (mdId) {
      const { data } = await (global.axios || axios).get(
        `https://api.mangadex.org/manga/${mdId}/feed?translatedLanguage[]=en&order[chapter]=desc&limit=500`,
        {
          headers: {
            "User-Agent":
              "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
          },
        },
      );
      const chapters = (data?.data || []).map((ch) => ({
        id: `mdch-${ch.id}`,
        number: parseFloat(ch.attributes?.chapter) || 0,
      }));

      return {
        TotalPages: 1,
        total: chapters.length,
        Chapters: chapters,
      };
    }

    return { TotalPages: 0, total: 0, Chapters: [] };
  } catch (err) {
    return { TotalPages: 0, total: 0, Chapters: [] };
  }
}

async function fetchChapterPages(chapterId) {
  try {
    if (String(chapterId).startsWith("mdch-")) {
      const realChId = String(chapterId).replace("mdch-", "");
      const { data } = await (global.axios || axios).get(
        `https://api.mangadex.org/at-home/server/${realChId}`,
        {
          headers: {
            "User-Agent":
              "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
          },
        },
      );
      const serverBase = data.baseUrl;
      const hash = data.chapter?.hash;
      const files = data.chapter?.data || [];

      return files.map((file, idx) => ({
        page: idx + 1,
        img: `${serverBase}/data/${hash}/${file}`,
      }));
    }

    const data = await requestComixApi(
      `/chapters/${chapterId}`,
      {},
      `${baseUrl}`,
    );
    const result = data?.result || data;
    const items = result?.pages?.items || [];
    return items.map((file, idx) => ({
      page: idx + 1,
      img: file.url,
    }));
  } catch (err) {
    return [];
  }
}

module.exports = {
  name: "comix",
  version: "4.0.0",
  MinAppVersion: "11.1.0",
  baseUrl,
  headerRules: [
    {
      match: ["comix", ".site", "kkplayer.wtf"],
      strip: ["Referer", "referer", "Origin", "origin"],
    },
  ],
  bypassDomains: [],
  latestManga,
  searchManga,
  fetchMangaInfo,
  fetchChapters,
  fetchChapterPages,
};
