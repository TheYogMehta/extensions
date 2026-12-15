/**
 * StrawVerse Extension - WeebCentral Scraper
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
 * and developer testing purposes only. It functions as a client-side parser
 * of publicly available web pages. The developers do not host or distribute
 * any copyrighted media. Users are responsible for compliance with the terms of
 * service of the target website.
 */

const cheerio = require("cheerio");
const baseUrl = "https://weebcentral.com";

const SEARCH_SORTS = [
  "Best Match",
  "Alphabet",
  "Popularity",
  "Subscribers",
  "Recently Added",
  "Latest Updates",
];
const SEARCH_ORDERS = ["Ascending", "Descending"];

function parseSearchArticles($) {
  const results = [];

  $("body article").each((index, article) => {
    const Manga = $(article).find("section").eq(0);
    if (Manga.length > 0) {
      let id = Manga.find("a").attr("href");
      if (id?.includes("/series/")) {
        id = id.split("/series/")?.[1].split("/")?.[0];
        if (id) {
          const MangaArticle = Manga?.find("article")?.eq(1);
          if (MangaArticle?.length > 0) {
            const image = MangaArticle?.find("picture > img")?.attr("src");
            const title = MangaArticle?.find(".text-ellipsis")
              ?.first()
              ?.text()
              ?.replaceAll("\n", "")
              ?.trim();

            if (title && image) {
              results.push({
                id: id,
                title: title,
                image: image,
              });
            }
          }
        }
      }
    }
  });

  return results;
}

async function fetchSearchPage({
  text = "",
  sort,
  order,
  filters = {},
  page = 1,
}) {
  const rawSort = filters?.sort || sort;
  const rawOrder = filters?.order || order;
  const safeSort = SEARCH_SORTS.includes(rawSort) ? rawSort : "Latest Updates";
  const safeOrder = SEARCH_ORDERS.includes(rawOrder) ? rawOrder : "Descending";
  const offset = (page - 1) * 32;

  const params = new URLSearchParams({
    limit: "32",
    offset: String(offset),
    text,
    sort: safeSort,
    order: safeOrder,
    official: filters?.official || "Any",
    anime: filters?.anime || "Any",
    adult: filters?.adult || "Any",
    display_mode: "Full Display",
  });

  if (filters?.status) params.append("included_status", filters.status);
  if (filters?.type) params.append("included_type", filters.type);
  if (filters?.genre) params.append("included_tag", filters.genre);

  const { data } = await global.axios.get(
    `${baseUrl}/search/data?${params.toString()}`,
  );

  const $ = cheerio.load(data);
  return { $, results: parseSearchArticles($) };
}

async function latestManga(page = 1, filters = {}) {
  try {
    const hasFilters = Boolean(
      filters?.genre ||
      filters?.status ||
      filters?.type ||
      filters?.sort ||
      filters?.order ||
      filters?.official ||
      filters?.anime ||
      filters?.adult,
    );
    if (hasFilters) {
      const { $, results } = await fetchSearchPage({
        filters,
        page,
      });
      return {
        current_page: page,
        hasNextPage: $("button[hx-get]").length > 0,
        results,
      };
    }

    const { data } = await global.axios.get(
      `${baseUrl}/latest-updates/${page}`,
    );
    const $ = cheerio.load(data);

    const latestMangas = [];

    $("article").each((_, article) => {
      const Manga = $(article);
      let id = Manga.find("a").attr("href");
      if (id?.includes("/series/")) {
        id = id.split("/series/")?.[1].split("/")?.[0];
        if (id) {
          const image = Manga.find("picture > img")?.attr("src") ?? null;
          const title =
            Manga.find(".font-semibold.text-lg")
              ?.text()
              ?.replaceAll("\n", "")
              ?.trim() ?? null;

          if (image && title) {
            latestMangas.push({
              id: id,
              title: title,
              image: image,
            });
          }
        }
      }
    });

    return {
      current_page: page,
      hasNextPage: $("button[hx-get]").length > 0,
      results: latestMangas,
    };
  } catch (err) {
    throw err;
  }
}

async function searchManga(query, page = 1, filters = {}) {
  try {
    const { $, results } = await fetchSearchPage({
      text: query,
      sort: filters?.sort || "Best Match",
      order: filters?.order || "Ascending",
      filters,
      page,
    });

    return {
      current_page: page,
      hasNextPage: $("button[hx-get]").length > 0,
      results: results,
    };
  } catch (err) {
    throw err;
  }
}

async function fetchMangaInfo(mangaId) {
  try {
    let mangaInfo = {
      id: mangaId,
      genres: [],
      type: "",
      author: "",
      released: "",
    };

    const { data } = await global.axios.get(`${baseUrl}/series/${mangaId}`);
    const $ = cheerio.load(data);
    const Main = $("main > div > section");

    if (Main.length > 0) {
      const LeftSections = Main.find("section");

      // left section
      mangaInfo.title = LeftSections.find("h1")
        .eq(0)
        ?.text()
        ?.trim()
        ?.toLowerCase();
      mangaInfo.image = LeftSections.find("picture > img").attr("src") || null;
      // extra info
      LeftSections.find("section")
        .eq(2)
        .find("ul")
        .find("li")
        .each((_, li) => {
          let strongTag = $(li)
            .find("strong")
            .text()
            .trim()
            .replace(":", "")
            .replace("(s)", "")
            .toLowerCase();

          if (strongTag === "tags") strongTag = "genres";

          if (mangaInfo.hasOwnProperty(strongTag)) {
            let value = $(li)
              .find("a, span")
              .map((_, el) => $(el).text().trim().replace(/,$/, ""))
              .get();

            value = [...new Set(value)].filter((v) => v !== "");

            mangaInfo[strongTag] = Array.isArray(mangaInfo[strongTag])
              ? value
              : value[0];
          }
        });

      // Right section
      const RightSections = Main.eq(0).children("section").eq(1);

      const descriptionSection = RightSections.find(
        "li:has(strong:contains('Description')) p",
      );

      mangaInfo.description = descriptionSection.length
        ? descriptionSection.text().trim()
        : null;
      if (mangaInfo.released) {
        const yMatch = String(mangaInfo.released).match(/\b(19\d\d|20\d\d)\b/);
        if (yMatch) mangaInfo.year = parseInt(yMatch[1], 10);
      }
    }

    return mangaInfo;
  } catch (err) {
    throw err;
  }
}

async function fetchChapters(mangaId) {
  try {
    const { data } = await global.axios.get(
      `${baseUrl}/series/${mangaId}/full-chapter-list`,
    );
    const $ = cheerio.load(data);

    let chapterLinks = [];
    const divs = $("div").toArray();

    for (
      let i = divs.length - 1, chapterNumber = 1;
      i >= 0;
      i--, chapterNumber++
    ) {
      const aTag = $(divs[i]).find("a").first();
      const href = aTag.attr("href");

      if (href) {
        let id = href.split("/chapters/")[1];
        if (id) {
          chapterLinks.push({
            id: id,
            number: chapterNumber,
          });
        }
      }
    }

    if (chapterLinks?.length > 0) {
      chapterLinks.reverse();
    }

    return {
      TotalPages: 1,
      total: chapterLinks?.length ?? 0,
      Chapters: chapterLinks,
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
    const { data } = await global.axios.get(
      `${baseUrl}/chapters/${chapterId}/images?is_prev=False&current_page=1&reading_style=long_strip`,
    );
    const $ = cheerio.load(data);

    const pages = $("img")
      .map((index, img) => ({
        page: index + 1,
        img: $(img).attr("src"),
      }))
      .get();

    return pages;
  } catch (err) {
    return [];
  }
}

module.exports = {
  name: "weebcentral",
  version: "5.0.0",
  baseUrl,
  headerRules: [
    {
      match: ["weebcentral", "temp.compsci88.com", "lastation.us"],
      headers: { Referer: "https://weebcentral.com/" },
    },
  ],
  bypassDomains: ["weebcentral"],
  filters: {
    genre: {
      label: "Genre",
      options: {
        All: "",
        Action: "Action",
        Adult: "Adult",
        Adventure: "Adventure",
        Comedy: "Comedy",
        Doujinshi: "Doujinshi",
        Drama: "Drama",
        Ecchi: "Ecchi",
        Fantasy: "Fantasy",
        "Gender Bender": "Gender Bender",
        Harem: "Harem",
        Hentai: "Hentai",
        Historical: "Historical",
        Horror: "Horror",
        Isekai: "Isekai",
        Josei: "Josei",
        Lolicon: "Lolicon",
        "Martial Arts": "Martial Arts",
        Mature: "Mature",
        Mecha: "Mecha",
        Mystery: "Mystery",
        Psychological: "Psychological",
        Romance: "Romance",
        "School Life": "School Life",
        "Sci-fi": "Sci-fi",
        Seinen: "Seinen",
        Shotacon: "Shotacon",
        Shoujo: "Shoujo",
        "Shoujo Ai": "Shoujo Ai",
        Shounen: "Shounen",
        "Shounen Ai": "Shounen Ai",
        "Slice of Life": "Slice of Life",
        Smut: "Smut",
        Sports: "Sports",
        Supernatural: "Supernatural",
        Tragedy: "Tragedy",
        Yaoi: "Yaoi",
        Yuri: "Yuri",
        Other: "Other",
      },
    },
    status: {
      label: "Status",
      options: {
        All: "",
        Ongoing: "Ongoing",
        Complete: "Complete",
        Hiatus: "Hiatus",
        Canceled: "Canceled",
      },
    },
    type: {
      label: "Type",
      options: {
        All: "",
        Manga: "Manga",
        Manhwa: "Manhwa",
        Manhua: "Manhua",
        OEL: "OEL",
      },
    },
    official: {
      label: "Official Translation",
      options: {
        Any: "Any",
        True: "True",
        False: "False",
      },
    },
    anime: {
      label: "Anime Adaptation",
      options: {
        Any: "Any",
        True: "True",
        False: "False",
      },
    },
    adult: {
      label: "Adult Content",
      options: {
        Any: "Any",
        True: "True",
        False: "False",
      },
    },
    order: {
      label: "Order",
      options: {
        Descending: "Descending",
        Ascending: "Ascending",
      },
    },
    sort: {
      label: "Sort By",
      options: {
        "Latest Updates": "Latest Updates",
        "Best Match": "Best Match",
        Alphabet: "Alphabet",
        Popularity: "Popularity",
        Subscribers: "Subscribers",
        "Recently Added": "Recently Added",
      },
    },
  },
  latestManga,
  searchManga,
  fetchMangaInfo,
  fetchChapters,
  fetchChapterPages,
};
