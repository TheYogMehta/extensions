/**
 * StrawVerse Extension - Asura Scans Scraper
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

const cheerio = require("cheerio");

const baseUrl = "https://asurascans.com";

async function fetchAsuraSeriesApi(page = 1, filters = {}, query = "") {
  const limit = 20;
  const currentPage = Math.max(1, parseInt(page, 10) || 1);
  const offset = (currentPage - 1) * limit;
  const params = new URLSearchParams();
  params.set("limit", String(limit));
  params.set("offset", String(offset));

  if (query && String(query).trim()) {
    params.set("q", String(query).trim());
  }
  if (filters?.genre) params.set("genres", filters.genre);
  if (filters?.status) params.set("status", filters.status);
  if (filters?.type) params.set("type", filters.type);
  if (filters?.min_chapters) params.set("min_chapters", filters.min_chapters);

  if (filters?.sort && typeof filters.sort === "string") {
    const [sortKey, orderDir] = filters.sort.split(":");
    if (sortKey) params.set("sort", sortKey);
    if (orderDir) params.set("order", orderDir);
  } else {
    params.set("sort", "latest");
    params.set("order", "desc");
  }

  const { data } = await global.axios.get(
    `${baseUrl}/api/series?${params.toString()}`,
  );
  const rows = Array.isArray(data?.data) ? data.data : [];
  const results = rows
    .filter((item) => item?.slug && item?.title)
    .map((item) => ({
      id: String(item.slug),
      title: item.title,
      image: item.cover || item.cover_url || null,
    }));

  const total = data?.meta?.total || results.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const hasNextPage =
    typeof data?.meta?.has_more === "boolean"
      ? data.meta.has_more
      : currentPage < totalPages;

  return {
    current_page: currentPage,
    totalPages,
    hasNextPage,
    results,
  };
}

async function latestManga(page = 1, filters = {}) {
  try {
    return await fetchAsuraSeriesApi(page, filters, "");
  } catch (_) {}
  try {
    const { data } = await global.axios.get(`${baseUrl}/browse?page=${page}`);
    const $ = cheerio.load(data);
    const results = [];

    $(".series-card").each((_, el) => {
      const a = $(el).find("a[href*='/comics/']").first();
      const href = a.attr("href") || $(el).attr("href");
      if (!href) return;

      const parts = href.split("/comics/");
      if (parts.length < 2) return;
      const id = parts[1].split("/")[0].split("?")[0];
      if (!id) return;

      const imgEl = $(el).find("img");
      const image = imgEl.attr("src") || imgEl.attr("data-src") || null;
      let title =
        $(el).find("h3").first().text().trim() || imgEl.attr("alt") || "";
      title = title.replace(/^[\d.]+\s*/, "").trim();

      if (title && image && !results.some((r) => r.id === id)) {
        results.push({
          id: id,
          title: title,
          image: image,
        });
      }
    });

    if (results.length === 0) {
      $("a[href*='/comics/']").each((_, el) => {
        const href = $(el).attr("href");
        if (!href) return;

        const parts = href.split("/comics/");
        if (parts.length < 2) return;
        const id = parts[1].split("/")[0].split("?")[0];
        if (!id) return;

        const imgEl = $(el).find("img");
        const image = imgEl.attr("src") || imgEl.attr("data-src") || null;
        let title = $(el).text().trim() || imgEl.attr("alt") || "";
        title = title.replace(/^[\d.]+\s*/, "").trim();

        if (title && image && !results.some((r) => r.id === id)) {
          results.push({
            id: id,
            title: title,
            image: image,
          });
        }
      });
    }

    let totalPages = null;
    const bodyText = $("body").text();
    const match =
      bodyText.match(/Browse\s*Series\s*(\d+)/i) ||
      bodyText.match(/Series\s*(\d+)/i);
    if (match) {
      const totalSeries = parseInt(match[1], 10);
      totalPages = Math.ceil(totalSeries / (results.length || 20));
    }

    return {
      current_page: page,
      totalPages: totalPages,
      hasNextPage: totalPages ? page < totalPages : results.length > 0,
      results: results,
    };
  } catch (err) {
    throw err;
  }
}

async function searchManga(query, page = 1, filters = {}) {
  try {
    if (!query) return latestManga(page, filters);
    try {
      return await fetchAsuraSeriesApi(page, filters, query);
    } catch (_) {}

    const { data } = await global.axios.get(
      `${baseUrl}/browse?q=${encodeURIComponent(query)}&page=${page}`,
    );
    const $ = cheerio.load(data);
    const results = [];

    $(".series-card").each((_, el) => {
      const a = $(el).find("a[href*='/comics/']").first();
      const href = a.attr("href") || $(el).attr("href");
      if (!href) return;

      const parts = href.split("/comics/");
      if (parts.length < 2) return;
      const id = parts[1].split("/")[0].split("?")[0];
      if (!id) return;

      const imgEl = $(el).find("img");
      const image = imgEl.attr("src") || imgEl.attr("data-src") || null;
      let title =
        $(el).find("h3").first().text().trim() || imgEl.attr("alt") || "";
      title = title.replace(/^[\d.]+\s*/, "").trim();

      const qLower = (query || "").toLowerCase();
      if (
        title &&
        image &&
        (!qLower || title.toLowerCase().includes(qLower)) &&
        !results.some((r) => r.id === id)
      ) {
        results.push({
          id: id,
          title: title,
          image: image,
        });
      }
    });

    if (results.length === 0) {
      $("a[href*='/comics/']").each((_, el) => {
        const href = $(el).attr("href");
        if (!href) return;

        const parts = href.split("/comics/");
        if (parts.length < 2) return;
        const id = parts[1].split("/")[0].split("?")[0];
        if (!id) return;

        const imgEl = $(el).find("img");
        const image = imgEl.attr("src") || imgEl.attr("data-src") || null;
        let title = $(el).text().trim() || imgEl.attr("alt") || "";
        title = title.replace(/^[\d.]+\s*/, "").trim();

        const qLower = (query || "").toLowerCase();
        if (
          title &&
          image &&
          (!qLower || title.toLowerCase().includes(qLower)) &&
          !results.some((r) => r.id === id)
        ) {
          results.push({
            id: id,
            title: title,
            image: image,
          });
        }
      });
    }

    return {
      current_page: page,
      hasNextPage: results.length > 0,
      results: results,
    };
  } catch (err) {
    throw err;
  }
}

async function fetchMangaInfo(mangaId) {
  try {
    const { data } = await global.axios.get(`${baseUrl}/comics/${mangaId}`);
    const $ = cheerio.load(data);

    const title = $("h1").first().text().trim() || "";
    const imageRaw =
      $("img[src*='covers']").first().attr("src") ||
      $("img[src*='asura-images']").first().attr("src") ||
      $("img").first().attr("src") ||
      "";
    const image = imageRaw || null;

    const description =
      $("span.font-medium.text-sm").first().text().trim() ||
      $(".description, .synopsis, p").first().text().trim() ||
      "";

    const genres = [];
    $("button:contains('Genre'), a[href*='genre']").each((_, el) => {
      const genre = $(el).text().trim();
      if (genre && !genres.includes(genre)) genres.push(genre);
    });

    let status = "Ongoing";
    let author = "";
    let type = "Manhwa";
    let released = "";

    $("div, p, span").each((_, el) => {
      const text = $(el).text().trim();
      if (text.startsWith("Status")) {
        status = text.replace("Status", "").trim();
      } else if (text.startsWith("Author")) {
        author = text.replace("Author", "").trim();
      } else if (text.startsWith("Type")) {
        type = text.replace("Type", "").trim();
      } else if (text.startsWith("Released")) {
        released = text.replace("Released", "").trim();
      }
    });

    let year = null;
    if (released) {
      const yMatch = String(released).match(/\b(19\d\d|20\d\d)\b/);
      if (yMatch) year = parseInt(yMatch[1], 10);
    }

    return {
      id: mangaId,
      title,
      image,
      description,
      genres,
      author,
      type,
      released,
      year,
      status,
    };
  } catch (err) {
    throw err;
  }
}

async function fetchChapters(mangaId) {
  try {
    const { data } = await global.axios.get(`${baseUrl}/comics/${mangaId}`);
    const $ = cheerio.load(data);
    const chapters = [];

    $("a[href*='/chapter/']").each((_, el) => {
      const href = $(el).attr("href");
      if (!href) return;

      let chapId = href;
      if (href.startsWith("/")) chapId = href.slice(1);
      if (chapId.startsWith("comics/")) chapId = chapId.replace("comics/", "");

      const text = $(el).text().trim();
      const numMatch =
        text.match(/chapter\s*([\d.]+)/i) || href.match(/chapter\/([\d.]+)/i);
      const number = numMatch ? parseFloat(numMatch[1]) : 0;

      if (!chapters.some((c) => c.id === chapId)) {
        chapters.push({
          id: chapId,
          number: number,
        });
      }
    });

    return {
      TotalPages: 1,
      total: chapters.length,
      Chapters: chapters,
    };
  } catch (err) {
    return {
      TotalPages: 0,
      total: 0,
      Chapters: [],
    };
  }
}

async function fetchChapterPages(chapterId) {
  try {
    let url = chapterId.startsWith("http")
      ? chapterId
      : `${baseUrl}/comics/${chapterId}`;

    const { data } = await global.axios.get(url);
    const $ = cheerio.load(data);
    const pages = [];

    $("img[src*='/asura-images/chapters/']").each((_, el) => {
      const src = $(el).attr("src") || $(el).attr("data-src");
      if (src && !pages.some((p) => p.img === src)) {
        pages.push({
          page: pages.length + 1,
          img: src,
        });
      }
    });

    return pages;
  } catch (err) {
    return [];
  }
}

module.exports = {
  name: "asurascans",
  version: "4.0.0",
  baseUrl,
  headerRules: [
    {
      match: ["asurascans", "asura-images", "asuracomic"],
      headers: { Referer: "https://asurascans.com/" },
    },
  ],
  bypassDomains: ["asurascans", "asuracomic"],
  latestManga,
  searchManga,
  fetchMangaInfo,
  fetchChapters,
  fetchChapterPages,
  filters: {
    genre: {
      label: "Genre",
      options: {
        All: "",
        Action: "action",
        Adventure: "adventure",
        Comedy: "comedy",
        "Crazy MC": "crazy-mc",
        "Dark Fantasy": "dark-fantasy",
        Demon: "demon",
        Drama: "drama",
        Dungeons: "dungeons",
        Fantasy: "fantasy",
        Game: "game",
        "Genius MC": "genius-mc",
        Isekai: "isekai",
        Magic: "magic",
        "Martial Arts": "martial-arts",
        Murim: "murim",
        Mystery: "mystery",
        Necromancer: "necromancer",
        Overpowered: "overpowered",
        Psychological: "psychological",
        Regression: "regression",
        Reincarnation: "reincarnation",
        Revenge: "revenge",
        Romance: "romance",
        "School Life": "school-life",
        "Sci-fi": "sci-fi",
        Shoujo: "shoujo",
        Shounen: "shounen",
        "Slice of Life": "slice-of-life",
        Supernatural: "supernatural",
        System: "system",
        Tower: "tower",
        Tragedy: "tragedy",
        Transmigration: "transmigration",
        Villain: "villain",
        Violence: "violence",
        Wuxia: "wuxia",
      },
    },
    status: {
      label: "Status",
      options: {
        All: "",
        Ongoing: "ongoing",
        Hiatus: "hiatus",
        Completed: "completed",
        Dropped: "dropped",
        "Season End": "season_end",
      },
    },
    type: {
      label: "Type",
      options: {
        All: "",
        Manhwa: "manhwa",
        Manga: "manga",
        Manhua: "manhua",
      },
    },
    min_chapters: {
      label: "Min Chapters",
      options: {
        All: "",
        "10+": "10",
        "25+": "25",
        "50+": "50",
        "100+": "100",
        "200+": "200",
      },
    },
    sort: {
      label: "Sort",
      options: {
        "Latest Update": "latest:desc",
        "Oldest Update": "latest:asc",
        Rating: "rating:desc",
        Popular: "popularity:desc",
        Bookmarks: "bookmarks:desc",
        "Title (A-Z)": "title:asc",
        "Title (Z-A)": "title:desc",
      },
    },
  },
};
