/**
 * StrawVerse Extension - MangaFire Scraper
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

const MANGADEX_HEADERS = {
  "User-Agent": "StrawVerse/12.2.0",
};

async function latestManga(page = 1, filters = {}) {
  try {
    const limit = 30;
    const offset = (page - 1) * limit;
    const params = new URLSearchParams({
      limit: String(limit),
      offset: String(offset),
      "includes[]": "cover_art",
      hasAvailableChapters: "true",
    });
    applyMangaFilters(params, filters, true);
    const { data } = await global.axios.get(
      `https://api.mangadex.org/manga?${params.toString()}`,
      { headers: MANGADEX_HEADERS },
    );

    const results = mapMangaResults(data);
    const total = data?.total ?? offset + results.length;

    return {
      current_page: page,
      hasNextPage: offset + results.length < total,
      results: results,
    };
  } catch (err) {
    throw err;
  }
}

async function searchManga(query, page = 1, filters = {}) {
  try {
    if (!query) return latestManga(page, filters);

    const limit = 30;
    const offset = (page - 1) * limit;
    const params = new URLSearchParams({
      title: query,
      limit: String(limit),
      offset: String(offset),
      "includes[]": "cover_art",
      hasAvailableChapters: "true",
    });
    applyMangaFilters(params, filters, false);
    const { data } = await global.axios.get(
      `https://api.mangadex.org/manga?${params.toString()}`,
      { headers: MANGADEX_HEADERS },
    );

    const results = mapMangaResults(data);
    const total = data?.total ?? offset + results.length;

    return {
      current_page: page,
      hasNextPage: offset + results.length < total,
      results: results,
    };
  } catch (err) {
    throw err;
  }
}

// Maps Discover filters (genre/status/sort) onto MangaDex API params.
// genre = MangaDex tag UUID, status = ongoing|completed|hiatus|cancelled,
// sort = latest-updated|most-followed|rating|title-az.
function applyMangaFilters(params, filters = {}, isDiscover = false) {
  const genreIds = resolveGenreIds(filters?.genre);
  for (const gid of genreIds) {
    params.append("includedTags[]", gid);
  }

  const status = String(filters?.status || "")
    .trim()
    .toLowerCase();
  if (["ongoing", "completed", "hiatus", "cancelled"].includes(status)) {
    params.append("status[]", status);
  }

  const sort = String(filters?.sort || "").trim();
  if (sort === "most-followed") {
    params.append("order[followedCount]", "desc");
  } else if (sort === "rating") {
    params.append("order[rating]", "desc");
  } else if (sort === "title-az") {
    params.append("order[title]", "asc");
  } else if (isDiscover) {
    params.append("order[updatedAt]", "desc");
  }
}

function resolveGenreIds(genre) {
  if (genre === undefined || genre === null || genre === "") return [];
  const list = Array.isArray(genre) ? genre : String(genre).split(",");
  return list.map((g) => String(g).trim()).filter(Boolean);
}

function mapMangaResults(data) {
  return (data?.data || []).map((m) => {
    const titleObj = m.attributes?.title || {};
    const title = titleObj.en || Object.values(titleObj)[0] || "Unknown";
    const rels = m.relationships || [];
    const fileName = rels.find((r) => r.type === "cover_art")?.attributes
      ?.fileName;
    const image = fileName
      ? `https://uploads.mangadex.org/covers/${m.id}/${fileName}.256.jpg`
      : null;

    return {
      id: `mf-${m.id}`,
      title: title,
      image: image || null,
    };
  });
}

async function fetchMangaInfo(mangaId) {
  try {
    const realId = mangaId.replace("mf-", "");
    const { data } = await global.axios.get(
      `https://api.mangadex.org/manga/${realId}?includes[]=cover_art&includes[]=author`,
      { headers: MANGADEX_HEADERS },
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
  } catch (err) {
    throw err;
  }
}

async function fetchChapters(mangaId, page = 1) {
  try {
    const realId = mangaId.replace("mf-", "");
    const limit = 500;
    const offset = (Math.max(1, parseInt(page, 10) || 1) - 1) * limit;
    const contentRatings =
      "&contentRating[]=safe&contentRating[]=suggestive&contentRating[]=erotica&contentRating[]=pornographic";
    let res = await global.axios.get(
      `https://api.mangadex.org/manga/${realId}/feed?translatedLanguage[]=en${contentRatings}&order[chapter]=desc&limit=${limit}&offset=${offset}`,
      { headers: MANGADEX_HEADERS },
    );
    let data = res.data;
    let readable = (data?.data || []).filter(
      (ch) => (ch.attributes?.pages ?? 0) > 0,
    );
    if (readable.length === 0) {
      res = await global.axios.get(
        `https://api.mangadex.org/manga/${realId}/feed?${contentRatings.slice(1)}&order[chapter]=desc&limit=${limit}&offset=${offset}`,
        { headers: MANGADEX_HEADERS },
      );
      data = res.data;
      readable = (data?.data || []).filter(
        (ch) => (ch.attributes?.pages ?? 0) > 0,
      );
    }
    const chapters = readable.map((ch) => ({
      id: `mfch-${ch.id}`,
      number: parseFloat(ch.attributes?.chapter) || 0,
      title: ch.attributes?.title || `Chapter ${ch.attributes?.chapter || ""}`,
    }));

    const total = data?.total ?? chapters.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));

    return {
      TotalPages: totalPages,
      total,
      Chapters: chapters,
    };
  } catch (err) {
    return { TotalPages: 0, total: 0, Chapters: [] };
  }
}

async function fetchChapterPages(chapterId) {
  try {
    const realChId = chapterId.replace("mfch-", "");
    const { data } = await global.axios.get(
      `https://api.mangadex.org/at-home/server/${realChId}`,
      { headers: MANGADEX_HEADERS },
    );
    const serverBase = data.baseUrl;
    const hash = data.chapter?.hash;
    const files = data.chapter?.data || [];

    return files.map((file, idx) => ({
      page: idx + 1,
      img: `${serverBase}/data/${hash}/${file}`,
    }));
  } catch (err) {
    return [];
  }
}

module.exports = {
  name: "mangafire",
  version: "4.0.1",
  baseUrl: "https://mangafire.to",
  headerRules: [
    {
      match: ["mangafire"],
      headers: { Referer: "https://mangafire.to/" },
    },
    {
      match: ["mangadex.org", "mangadex.network"],
      headers: { "User-Agent": "StrawVerse/12.2.0" },
      strip: ["Referer", "referer", "Origin", "origin"],
    },
  ],
  bypassDomains: ["mangafire"],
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
        Action: "391b0423-d847-456f-aff0-8b0cfc03066b",
        Adventure: "87cc87cd-a395-47af-b27a-93258283bbc6",
        Comedy: "4d32cc48-9f00-4cca-9b5a-a839f0764984",
        Crime: "5ca48985-9a9d-4bd8-be29-80dc0303db72",
        Drama: "b9af3a63-f058-46de-a9a0-e0c13906197a",
        Fantasy: "cdc58593-87dd-415e-bbc0-2ec27bf404cc",
        Harem: "aafb99c1-7f60-43fa-b75f-fc9502ce29c7",
        Historical: "33771934-028e-4cb3-8744-691e866a923e",
        Horror: "cdad7e68-1419-41dd-bdce-27753074a640",
        Isekai: "ace04997-f6bd-436e-b261-779182193d3d",
        "Martial Arts": "799c202e-7daa-44eb-9cf7-8a3c0441531e",
        Mecha: "50880a9d-5440-4732-9afb-8f457127e836",
        Medical: "c8cbe35b-1b2b-4a3f-9c37-db84c4514856",
        Music: "f42fbf9e-188a-447b-9fdc-f19dc1e4d685",
        Mystery: "ee968100-4191-4968-93d3-f82d72be7e46",
        Philosophical: "b1e97889-25b4-4258-b28b-cd7f4d28ea9b",
        Psychological: "3b60b75c-a2d7-4860-ab56-05f391bb889c",
        Romance: "423e2eae-a7a2-4a8b-ac03-a8351462d71d",
        "School Life": "caaa44eb-cd40-4177-b930-79d3ef2afe87",
        "Sci-Fi": "256c8bd9-4904-4360-bf4f-508a76d67183",
        "Slice of Life": "e5301a23-ebd9-49dd-a0cb-2add944c7fe9",
        Sports: "69964a64-2f90-4d33-beeb-f3ed2875eb4c",
        Supernatural: "eabc5b4c-6aff-42f3-b657-3e90cbd00b75",
        Thriller: "07251805-a27e-4d59-b488-f0bfbec15168",
        Tragedy: "f8f62932-27da-4fe4-8ee1-6779a8c5edba",
      },
    },
    status: {
      label: "Status",
      options: {
        All: "",
        Ongoing: "ongoing",
        Completed: "completed",
        Hiatus: "hiatus",
        Cancelled: "cancelled",
      },
    },
    sort: {
      label: "Sort",
      options: {
        Latest: "latest-updated",
        "Most Followed": "most-followed",
        Rating: "rating",
        "Title A-Z": "title-az",
      },
    },
  },
};
