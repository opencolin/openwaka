import type * as PageTree from "fumadocs-core/page-tree";
import type { AdvancedIndex } from "fumadocs-core/search/server";
import { micromark } from "micromark";
import { gfm, gfmHtml } from "micromark-extension-gfm";
import { localePath } from "@/i18n/metadata";
import docsLocales from "@/lib/generated/docs-locales.json";
import productManual from "@/lib/generated/product-manual.json";
import { DOCS_LOCALES, DOCS_PATH, docHref, docMarkdownHref, type DocsLocale } from "@/lib/landing-path";

/**
 * The public product documentation (`/docs`), built from the product manual (knowledge/manual, compiled by
 * scripts/build-product-manual.mjs). Only articles that are public and shipped are published: every other article is
 * absent from the pages, the Markdown, llms.txt and the sitemap. The Chinese and Portuguese pages show the translations in
 * knowledge/locales (compiled by scripts/build-docs-locales.mjs) under the same ids; Markdown and llms.txt stay English.
 */

type ManualTopic = { id: string; title: string; summary: string; category: string; visibility: string; status: string; body: string };

export type DocArticle = Pick<ManualTopic, "id" | "title" | "summary" | "category" | "body">;

/** The manual's categories, in the order the Docs show them. */
export const DOC_CATEGORIES = [
  "getting-started",
  "chat-apps",
  "capabilities",
  "integrations",
  "automations",
  "workspace",
  "team-and-security",
  "billing",
  "boundaries",
] as const;
type DocCategory = (typeof DOC_CATEGORIES)[number];

/** The Docs search endpoint (app/api/docs-search/route.ts) the search dialog calls. */
export const DOCS_SEARCH_API = "/api/docs-search";

/** llms.txt's one-line summary; llms.txt and the Markdown are English only. */
const LLMS_SUMMARY = "Waka is your team's AI coworker on the web and in WhatsApp, Telegram, iMessage and Slack. These are its product docs, one Markdown article per feature.";

/** Page copy per Docs language. Group names follow DOC_CATEGORIES. */
export const DOCS_COPY = {
  en: {
    docs: "Docs",
    siteTitle: "Waka Docs",
    indexTitle: "Waka documentation",
    indexLead: "Set up your team, connect your apps and learn what Waka can do.",
    indexDescription: "Learn how to use Waka on the web, in WhatsApp, Telegram, iMessage and Slack. Find guides to integrations, skills, scheduled tasks, team settings and billing.",
    forAgents: "For AI tools",
    home: "openwaka.com",
    start: "Start free",
    openConsole: "Open console",
    openIn: "Open in",
    askPrompt: "Read {url}, I want to ask questions about it.",
    groups: {
      "getting-started": "Getting started",
      "chat-apps": "Chat apps",
      capabilities: "Capabilities",
      integrations: "Integrations",
      automations: "Automations",
      workspace: "Workspace",
      "team-and-security": "Team & security",
      billing: "Billing",
      boundaries: "Boundaries",
    },
  },
  zh: {
    docs: "文档",
    siteTitle: "Waka 文档",
    indexTitle: "Waka 使用文档",
    indexLead: "从创建团队、连接应用开始，了解怎么用 Waka 处理日常工作。",
    indexDescription: "了解如何在网页、WhatsApp、Telegram、iMessage 和 Slack 里使用 Waka，查看技能、集成、定时任务、团队管理和计费指南。",
    forAgents: "给 AI 工具（英文）",
    home: "openwaka.com",
    start: "免费使用",
    openConsole: "进入控制台",
    openIn: "在 AI 中打开",
    askPrompt: "请阅读 {url}，我想问一些关于它的问题，请用中文回答。",
    groups: {
      "getting-started": "入门",
      "chat-apps": "聊天应用",
      capabilities: "能力",
      integrations: "集成",
      automations: "自动化",
      workspace: "工作台",
      "team-and-security": "团队与安全",
      billing: "计费",
      boundaries: "边界",
    },
  },
  "pt-BR": {
    docs: "Docs",
    siteTitle: "Docs da Waka",
    indexTitle: "Documentação da Waka",
    indexLead: "Configure sua equipe, conecte seus apps e veja como usar a Waka no dia a dia.",
    indexDescription: "Aprenda a usar a Waka no navegador, no WhatsApp, no Telegram, no iMessage e no Slack. Consulte guias de integrações, habilidades, tarefas agendadas, equipes e cobrança.",
    forAgents: "Para ferramentas de IA (em inglês)",
    home: "openwaka.com",
    start: "Começar grátis",
    openConsole: "Abrir o console",
    openIn: "Abrir em",
    askPrompt: "Leia {url}, quero fazer perguntas sobre isso. Responda em português.",
    groups: {
      "getting-started": "Primeiros passos",
      "chat-apps": "Apps de mensagens",
      capabilities: "Recursos",
      integrations: "Integrações",
      automations: "Automações",
      workspace: "Espaço de trabalho",
      "team-and-security": "Equipe e segurança",
      billing: "Cobrança",
      boundaries: "Limites",
    },
  },
  de: {
    docs: "Docs",
    siteTitle: "Waka Docs",
    indexTitle: "Waka-Dokumentation",
    indexLead: "Was Waka leistet, wo Waka funktioniert, wie Sie Waka nutzen und wo die Grenzen liegen – ein kurzer Artikel je Funktion.",
    indexDescription: "So nutzen Sie Waka, den KI-Kollegen Ihres Teams im Web sowie in WhatsApp, Telegram, iMessage und Slack: Chat-Apps, Skills, Integrationen, geplante Aufgaben, Teams und Abrechnung.",
    forAgents: "Für KI-Tools (auf Englisch)",
    home: "openwaka.com",
    start: "Kostenlos starten",
    openConsole: "Konsole öffnen",
    openIn: "Öffnen in",
    askPrompt: "Lies {url}, ich möchte Fragen dazu stellen. Antworte auf Deutsch.",
    groups: {
      "getting-started": "Erste Schritte",
      "chat-apps": "Chat-Apps",
      capabilities: "Funktionen",
      integrations: "Integrationen",
      automations: "Automatisierungen",
      workspace: "Arbeitsbereich",
      "team-and-security": "Team und Sicherheit",
      billing: "Abrechnung",
      boundaries: "Grenzen",
    },
  },
} as const satisfies Record<DocsLocale, unknown>;

/**
 * Fumadocs UI's own labels (search, table of contents, pagination, theme and sidebar buttons) per Docs language, keyed by the
 * English text and its note as fumadocs-ui/.translations lists them. English needs none.
 */
export const DOCS_UI_TRANSLATIONS: Record<DocsLocale, Record<string, string>> = {
  en: {},
  zh: {
    "Search(search trigger)": "搜索",
    "Search(search dialog)": "搜索文档",
    "Open Search(search trigger)(aria-label)": "打开搜索",
    "Close Search(search dialog)(aria-label)": "关闭搜索",
    "No results found(search dialog)": "没有找到结果",
    "Search failed(search dialog)": "搜索失败",
    "On this page(table of contents)": "本页内容",
    "No Headings(table of contents)": "没有小标题",
    "Table of Contents(inline table of contents)": "目录",
    "Next Page(pagination)": "下一篇",
    "Previous Page(pagination)": "上一篇",
    "Choose a language(language switcher)": "选择语言",
    "Toggle Theme(theme switcher)(aria-label)": "切换主题",
    "Light(theme switcher)(aria-label)": "浅色",
    "Dark(theme switcher)(aria-label)": "深色",
    "System(theme switcher)(aria-label)": "跟随系统",
    "Open Sidebar(sidebar)(aria-label)": "打开侧栏",
    "Close Sidebar(sidebar)(aria-label)": "关闭侧栏",
    "Close Sidebar(aria-label)": "关闭侧栏",
    "Collapse Sidebar(sidebar)(aria-label)": "收起侧栏",
    "Toggle Menu(home layout header)(aria-label)": "打开菜单",
    "Skip to Content(skip link)": "跳到正文",
    "Copy Anchor Link(heading anchor)(aria-label)": "复制本节链接",
    "Copied Anchor Link(heading anchor)(aria-label)": "已复制本节链接",
    "Copy Text(code block)(aria-label)": "复制",
    "Copied Text(code block)(aria-label)": "已复制",
  },
  "pt-BR": {
    "Search(search trigger)": "Buscar",
    "Search(search dialog)": "Buscar na documentação",
    "Open Search(search trigger)(aria-label)": "Abrir a busca",
    "Close Search(search dialog)(aria-label)": "Fechar a busca",
    "No results found(search dialog)": "Nenhum resultado",
    "Search failed(search dialog)": "A busca falhou",
    "On this page(table of contents)": "Nesta página",
    "No Headings(table of contents)": "Sem seções",
    "Table of Contents(inline table of contents)": "Sumário",
    "Next Page(pagination)": "Próximo",
    "Previous Page(pagination)": "Anterior",
    "Choose a language(language switcher)": "Escolha o idioma",
    "Toggle Theme(theme switcher)(aria-label)": "Mudar o tema",
    "Light(theme switcher)(aria-label)": "Claro",
    "Dark(theme switcher)(aria-label)": "Escuro",
    "System(theme switcher)(aria-label)": "Do sistema",
    "Open Sidebar(sidebar)(aria-label)": "Abrir a barra lateral",
    "Close Sidebar(sidebar)(aria-label)": "Fechar a barra lateral",
    "Close Sidebar(aria-label)": "Fechar a barra lateral",
    "Collapse Sidebar(sidebar)(aria-label)": "Recolher a barra lateral",
    "Toggle Menu(home layout header)(aria-label)": "Abrir o menu",
    "Skip to Content(skip link)": "Pular para o conteúdo",
    "Copy Anchor Link(heading anchor)(aria-label)": "Copiar o link da seção",
    "Copied Anchor Link(heading anchor)(aria-label)": "Link da seção copiado",
    "Copy Text(code block)(aria-label)": "Copiar",
    "Copied Text(code block)(aria-label)": "Copiado",
  },
  de: {
    "Search(search trigger)": "Suchen",
    "Search(search dialog)": "In der Dokumentation suchen",
    "Open Search(search trigger)(aria-label)": "Suche öffnen",
    "Close Search(search dialog)(aria-label)": "Suche schließen",
    "No results found(search dialog)": "Keine Ergebnisse",
    "Search failed(search dialog)": "Die Suche ist fehlgeschlagen",
    "On this page(table of contents)": "Auf dieser Seite",
    "No Headings(table of contents)": "Keine Abschnitte",
    "Table of Contents(inline table of contents)": "Inhaltsverzeichnis",
    "Next Page(pagination)": "Weiter",
    "Previous Page(pagination)": "Zurück",
    "Choose a language(language switcher)": "Sprache wählen",
    "Toggle Theme(theme switcher)(aria-label)": "Design wechseln",
    "Light(theme switcher)(aria-label)": "Hell",
    "Dark(theme switcher)(aria-label)": "Dunkel",
    "System(theme switcher)(aria-label)": "Systemstandard",
    "Open Sidebar(sidebar)(aria-label)": "Seitenleiste öffnen",
    "Close Sidebar(sidebar)(aria-label)": "Seitenleiste schließen",
    "Close Sidebar(aria-label)": "Seitenleiste schließen",
    "Collapse Sidebar(sidebar)(aria-label)": "Seitenleiste einklappen",
    "Toggle Menu(home layout header)(aria-label)": "Menü öffnen",
    "Skip to Content(skip link)": "Zum Inhalt springen",
    "Copy Anchor Link(heading anchor)(aria-label)": "Link zum Abschnitt kopieren",
    "Copied Anchor Link(heading anchor)(aria-label)": "Link zum Abschnitt kopiert",
    "Copy Text(code block)(aria-label)": "Kopieren",
    "Copied Text(code block)(aria-label)": "Kopiert",
  },
};

export type DocGroup = { category: DocCategory; title: string; articles: DocArticle[] };

/** Read first in its group: what Waka is comes before how to start. */
const LEADS = ["overview"];

/** Public, shipped articles in group order; in a group, LEADS first, then by id (the manual's own order). */
export function publishedArticles(topics: readonly ManualTopic[] = productManual.topics): DocArticle[] {
  const rank = (category: string) => DOC_CATEGORIES.indexOf(category as DocCategory);
  const lead = (id: string) => (LEADS.includes(id) ? 0 : 1);
  return topics
    .filter((topic) => topic.visibility === "public" && topic.status === "shipped" && rank(topic.category) >= 0)
    .map(({ id, title, summary, category, body }) => ({ id, title, summary, category, body }))
    .sort((left, right) => rank(left.category) - rank(right.category) || lead(left.id) - lead(right.id) || left.id.localeCompare(right.id));
}

const PUBLISHED = publishedArticles();

type Translation = Pick<DocArticle, "id" | "title" | "summary" | "body">;

/**
 * The published articles as `locale` shows them: same ids, groups and order as English, with the translated title, summary
 * and body where knowledge/locales has one (a missing translation, which the test suite refuses, falls back to English).
 */
export function localizedArticles(
  locale: DocsLocale,
  articles: readonly DocArticle[] = PUBLISHED,
  translations: Partial<Record<DocsLocale, readonly Translation[]>> = docsLocales.locales,
): DocArticle[] {
  const translated = new Map((translations[locale] ?? []).map((entry) => [entry.id, entry]));
  return articles.map((article) => {
    const entry = translated.get(article.id);
    return entry ? { ...article, title: entry.title, summary: entry.summary, body: entry.body } : article;
  });
}

const LOCALIZED = Object.fromEntries(DOCS_LOCALES.map((locale) => [locale, localizedArticles(locale)])) as Record<DocsLocale, DocArticle[]>;

/** The published article with this id, or undefined (an internal, beta or unknown id). */
export function publishedArticle(id: string, articles: readonly DocArticle[] = PUBLISHED): DocArticle | undefined {
  return articles.find((article) => article.id === id);
}

/** The published article with this id in `locale`. */
export function localizedArticle(id: string, locale: DocsLocale): DocArticle | undefined {
  return publishedArticle(id, LOCALIZED[locale]);
}

export function publishedIds(articles: readonly DocArticle[] = PUBLISHED): string[] {
  return articles.map((article) => article.id);
}

/** The Docs index and an article in `locale`: `/docs/memory`, `/zh/docs/memory`, `/pt-br/docs/memory`. */
export function docsIndexUrl(locale: DocsLocale): string {
  return localePath(DOCS_PATH, locale);
}

export function docUrl(id: string, locale: DocsLocale): string {
  return localePath(docHref(id), locale);
}

/** The groups that have published articles, in category order, named in `locale`. */
export function docGroups(locale: DocsLocale, articles: readonly DocArticle[] = LOCALIZED[locale]): DocGroup[] {
  return DOC_CATEGORIES.map((category) => ({
    category,
    title: DOCS_COPY[locale].groups[category],
    articles: articles.filter((article) => article.category === category),
  })).filter((group) => group.articles.length > 0);
}

/** An article as one Markdown file: the title as H1, the summary, then the body. `/docs/<id>.md` and Copy Markdown serve this. */
export function articleMarkdown(article: Pick<DocArticle, "title" | "summary" | "body">): string {
  return `# ${article.title}\n\n${article.summary}\n\n${article.body.trim()}\n`;
}

/** A heading's anchor: lowercase words joined by hyphens ("Limits and boundaries" → "limits-and-boundaries"). */
export function headingSlug(text: string): string {
  return text.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "section";
}

export type TocEntry = { id: string; text: string };

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", "#x27": "'" };
const decode = (html: string) => html.replace(/<[^>]+>/g, "").replace(/&(amp|lt|gt|quot|#39|#x27);/g, (_, name: string) => ENTITIES[name]);

type RenderOptions = {
  /** Published ids: a link to one of these articles' Markdown opens its page instead. */
  ids?: readonly string[];
  /** The language the article links point to. */
  locale?: DocsLocale;
  /** The H2 anchors to use, in order; a translation passes its English article's, so `#how-to-use-it` works in every language. */
  anchors?: readonly string[];
};

/**
 * Renders an article body to HTML on the server and lists its H2s. micromark escapes raw HTML and drops unsafe links.
 * Each H2 gets a stable id from its text (deduplicated with -2, -3), or the given anchor, so `/docs/<id>#how-to-use-it`
 * keeps working. A link to another article's Markdown file (`[Link WhatsApp](link-whatsapp.md)`, as it resolves in the .md
 * version) opens that article's page in the same language instead.
 */
export function renderArticle(body: string, { ids = publishedIds(), locale = "en", anchors }: RenderOptions = {}): { html: string; toc: TocEntry[] } {
  const toc: TocEntry[] = [];
  const used = new Map<string, number>();
  const html = micromark(body, { extensions: [gfm()], htmlExtensions: [gfmHtml()] })
    .replace(/<h2>([\s\S]*?)<\/h2>/g, (_, inner: string) => {
      const text = decode(inner).trim();
      const base = anchors?.[toc.length] ?? headingSlug(text);
      const count = (used.get(base) ?? 0) + 1;
      used.set(base, count);
      const id = count === 1 ? base : `${base}-${count}`;
      toc.push({ id, text });
      return `<h2 id="${id}">${inner}</h2>`;
    })
    .replace(/href="(?:\.\/)?([a-z0-9-]+)\.md(#[^"]*)?"/g, (whole, id: string, hash = "") => (ids.includes(id) ? `href="${docUrl(id, locale)}${hash}"` : whole));
  return { html, toc };
}

/** An article rendered in `locale`, its H2 anchors taken from the English article so a section link works in every language. */
export function renderLocalizedArticle(article: DocArticle, locale: DocsLocale): { html: string; toc: TocEntry[] } {
  const english = publishedArticle(article.id);
  const anchors = locale === "en" || !english ? undefined : renderArticle(english.body).toc.map((entry) => entry.id);
  return renderArticle(article.body, { locale, anchors });
}

/**
 * The Docs sidebar (Fumadocs page tree): one folder per group, open, its articles as pages, in Docs order. Prev/next and the
 * breadcrumb follow the same tree.
 */
export function docsPageTree(locale: DocsLocale, articles: readonly DocArticle[] = LOCALIZED[locale]): PageTree.Root {
  return {
    name: DOCS_COPY[locale].siteTitle,
    children: docGroups(locale, articles).map((group) => ({
      type: "folder",
      $id: group.category,
      name: group.title,
      defaultOpen: true,
      children: group.articles.map((article) => ({ type: "page", $id: article.id, name: article.title, url: docUrl(article.id, locale) })),
    })),
  };
}

/**
 * An article's summary cut to one short line for the index cards: its first clause (up to a colon, semicolon or full stop,
 * in Latin or Chinese punctuation), shortened at a word to at most `max` characters (Chinese, which has no spaces, at `max / 2`).
 */
export function shortSummary(summary: string, max = 90): string {
  const clause = summary.split(/(?<=[.:;])\s|(?<=[。：；])/)[0].replace(/[.:;。：；]$/, "");
  if (/[㐀-鿿]/.test(clause)) return clause.length <= max / 2 ? clause : `${clause.slice(0, max / 2 - 1)}…`;
  if (clause.length <= max) return clause;
  return `${clause.slice(0, clause.lastIndexOf(" ", max - 1)).replace(/[,\s]+$/, "")}…`;
}

/** Text blocks of rendered HTML (paragraphs, list items, cells), tags and entities removed. */
const textBlocks = (html: string) =>
  html
    .split(/<\/(?:p|li|h3|h4|td|th|blockquote|pre)>/)
    .map((block) => decode(block).replace(/\s+/g, " ").trim())
    .filter(Boolean);

/**
 * The Docs search index (Fumadocs advanced search, app/api/docs-search) for one language: per published article its title,
 * summary, group, and the body's text under each H2 with the same anchors as the page, so a hit opens at its section.
 */
export function docsSearchIndexes(locale: DocsLocale, articles: readonly DocArticle[] = LOCALIZED[locale]): (AdvancedIndex & { locale: DocsLocale })[] {
  return articles.map((article) => {
    const parts = renderLocalizedArticle(article, locale).html.split(/<h2 id="([^"]+)">([\s\S]*?)<\/h2>/);
    const headings: AdvancedIndex["structuredData"]["headings"] = [];
    const contents: AdvancedIndex["structuredData"]["contents"] = textBlocks(parts[0]).map((content) => ({ heading: undefined, content }));
    for (let at = 1; at < parts.length; at += 3) {
      headings.push({ id: parts[at], content: decode(parts[at + 1]).trim() });
      contents.push(...textBlocks(parts[at + 2]).map((content) => ({ heading: parts[at], content })));
    }
    return {
      id: `${locale}:${article.id}`,
      locale,
      title: article.title,
      description: article.summary,
      breadcrumbs: [DOCS_COPY[locale].groups[article.category as DocCategory]],
      url: docUrl(article.id, locale),
      structuredData: { headings, contents },
    };
  });
}

/** https://llmstxt.org: the site name, a one-line summary, then each group's English articles with their Markdown address. */
export function llmsTxt(origin: string, articles: readonly DocArticle[] = PUBLISHED): string {
  const sections = docGroups("en", articles).map(
    (group) => `## ${group.title}\n\n${group.articles.map((article) => `- [${article.title}](${origin}${docMarkdownHref(article.id)}): ${article.summary}`).join("\n")}`,
  );
  return `# Waka\n\n> ${LLMS_SUMMARY}\n\n${sections.join("\n\n")}\n`;
}

/** Every published article's English Markdown, in Docs order, for tools that read the whole documentation at once. */
export function llmsFullTxt(articles: readonly DocArticle[] = PUBLISHED): string {
  return articles.map(articleMarkdown).join("\n");
}
