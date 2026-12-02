import { SiteSchema, type Site, type Page, type BlogPost, type FontKey } from "@siteforge/contracts";
import { localePrefix, siteStrings, nativeLabel, formatDate, localeDir } from "@siteforge/i18n";
import { html, raw, safeHref, esc, type Html } from "./escape.js";
import { BASE_CSS, FAMILY_CSS, EDIT_CSS, themeCss, headerCss, buttonCss, effectivePalette } from "./css.js";
import { renderSection, type RenderContext } from "./sections.js";
import { SITE_JS, EDITOR_BRIDGE_JS } from "./site-js.js";
import { fontFile, FONT_SUBSETS } from "./fonts.js";

export const RENDERER_VERSION = 1;

export type RenderMode = "demo" | "live" | "edit";

export interface RenderOptions {
  mode: RenderMode;
  /** Public site identifier used by forms/analytics (not a secret). */
  siteId: string;
  /** Origin of the public intake Worker, e.g. https://forms.siteforge.kratt.nz */
  publicApiOrigin: string | null;
  /** Live only: canonical origin, e.g. https://example.co.nz */
  canonicalOrigin?: string;
  /** Prefix for every generated URL (used by authenticated draft previews). Default "". */
  basePath?: string;
  /** Edit mode only: dashboard origin allowed to receive editor messages. */
  editorParentOrigin?: string;
  /** Origin allowed to frame demo deployments (the dashboard), if any. */
  frameAncestor?: string;
  /** Favicon SVG from the brand kit. A monogram is generated when absent. */
  faviconSvg?: string;
  /**
   * Export build for self-hosting: live-mode HTML (no demo banner, indexable) without platform form/analytics
   * endpoints. Includes reviewed locales plus the default locale; contact forms are replaced by contact details.
   */
  exportBuild?: boolean;
}

/** FNV-1a 32-bit: deterministic, synchronous fingerprint for cache-busting file names (not security). */
export function fingerprint(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

export function monogramFavicon(name: string, bg: string, fg: string): string {
  const letter = [...name.trim()][0]?.toUpperCase() ?? "S";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="${esc(bg)}"/><text x="32" y="44" text-anchor="middle" font-family="system-ui,-apple-system,Segoe UI,Roboto,sans-serif" font-size="34" font-weight="700" fill="${esc(fg)}">${esc(letter)}</text></svg>`;
}

/** A file in the static bundle. Binary content is referenced, not embedded, so rendering stays pure. */
export type RenderedFile =
  | { path: string; kind: "text"; contentType: string; content: string }
  | { path: string; kind: "font"; contentType: "font/woff2"; source: string }
  | { path: string; kind: "asset"; contentType: string; storageKey: string; sha256: string };

export interface RenderResult {
  files: RenderedFile[];
  routes: { path: string; locale: string; pageId: string; kind: "page" | "post" }[];
  warnings: string[];
  rendererVersion: number;
}

interface Route {
  path: string;
  locale: string;
  pageId: string;
  post?: BlogPost;
}

export function publishableLocales(site: Site): string[] {
  return site.locales.filter((l) => l.enabled && l.status === "reviewed").map((l) => l.code);
}

/** Locales that are rendered for a mode. Live publishes only enabled + reviewed locales. */
export function renderLocales(site: Site, mode: RenderMode): string[] {
  if (mode === "live") return publishableLocales(site);
  return site.locales.filter((l) => l.enabled || l.code === site.defaultLocale).map((l) => l.code);
}

function blogBaseSlug(site: Site, locale: string): string {
  const blogPage = site.pages.find((p) => p.sections.some((s) => s.kind === "blog-index"));
  if (blogPage && blogPage.id !== "home") return blogPage.slug[locale] ?? blogPage.slug[site.defaultLocale] ?? "blog";
  return "blog";
}

export function pagePath(site: Site, page: Page, locale: string, locales: string[]): string {
  const prefix = localePrefix(locale, site.defaultLocale, locales);
  if (page.id === "home") return `${prefix}/`;
  const slug = page.slug[locale] ?? page.slug[site.defaultLocale] ?? page.id;
  return `${prefix}/${slug}/`;
}

export function postPath(site: Site, post: BlogPost, locale: string, locales: string[]): string | null {
  const pc = post.content[locale] ?? post.content[site.defaultLocale];
  if (!pc) return null;
  const prefix = localePrefix(locale, site.defaultLocale, locales);
  return `${prefix}/${blogBaseSlug(site, locale)}/${pc.slug}/`;
}

export function renderSite(input: Site, opts: RenderOptions): RenderResult {
  const site = SiteSchema.parse(input); // validate at the render boundary
  const basePath = (opts.basePath ?? "").replace(/\/$/, "");
  const assetBase = `${basePath}/assets/`;
  const locales = opts.exportBuild
    ? site.locales.filter((l) => l.code === site.defaultLocale || (l.enabled && l.status === "reviewed")).map((l) => l.code)
    : renderLocales(site, opts.mode);
  if (opts.exportBuild && (opts.mode !== "live" || opts.publicApiOrigin)) throw new Error("exportBuild requires mode 'live' and no publicApiOrigin");
  const warnings: string[] = [];
  if (locales.length === 0) throw new Error("No publishable locales");

  const routes: Route[] = [];
  for (const locale of locales) {
    for (const page of site.pages) routes.push({ path: pagePath(site, page, locale, locales), locale, pageId: page.id });
    if (site.blog.enabled) {
      for (const post of site.blog.posts) {
        const p = postPath(site, post, locale, locales);
        if (p) routes.push({ path: p, locale, pageId: "blog-post", post });
      }
    }
  }
  const seen = new Set<string>();
  for (const r of routes) {
    if (seen.has(r.path)) throw new Error(`Route collision: ${r.path}`);
    seen.add(r.path);
  }

  const assetPath = new Map(site.assets.map((a) => [a.id, a.file] as const));
  const assetUrl = (id: string) => (assetPath.has(id) ? `${basePath}/${assetPath.get(id)}` : null);

  const files: RenderedFile[] = [];
  const css = [themeCss(site.theme, assetBase), BASE_CSS, FAMILY_CSS[site.template], headerCss(site.theme), buttonCss(site.theme), opts.mode === "edit" ? EDIT_CSS : ""].join("\n");
  const cssPath = `assets/site.${fingerprint(css)}.css`;
  const jsPath = `assets/site.${fingerprint(SITE_JS)}.js`;
  files.push({ path: cssPath, kind: "text", contentType: "text/css; charset=utf-8", content: css });
  files.push({ path: jsPath, kind: "text", contentType: "text/javascript; charset=utf-8", content: SITE_JS });
  if (opts.mode === "edit") files.push({ path: "assets/editor.js", kind: "text", contentType: "text/javascript; charset=utf-8", content: EDITOR_BRIDGE_JS });
  const p = effectivePalette(site.theme);
  files.push({ path: "favicon.svg", kind: "text", contentType: "image/svg+xml", content: opts.faviconSvg ?? monogramFavicon(site.business.name, p.primary, p.onPrimary) });

  const fonts = new Set<FontKey>([site.theme.fonts.heading, site.theme.fonts.body]);
  for (const key of fonts) for (const { subset } of FONT_SUBSETS) {
    const file = fontFile(key, subset);
    files.push({ path: `assets/fonts/${file}`, kind: "font", contentType: "font/woff2", source: file });
  }
  for (const a of site.assets) files.push({ path: a.file, kind: "asset", contentType: a.mime, storageKey: a.storageKey, sha256: a.sha256 });

  for (const route of routes) {
    const t = siteStrings(route.locale);
    const ctx: RenderContext = {
      site,
      locale: route.locale,
      mode: opts.mode,
      t,
      assetUrl,
      pageId: route.pageId,
      postUrl: (post) => {
        const p = postPath(site, post, route.locale, locales);
        return p ? basePath + p : null;
      },
      publicApi: opts.publicApiOrigin ? { origin: opts.publicApiOrigin, siteId: opts.siteId } : null,
      usedFallback: false,
    };
    const page = site.pages.find((p) => p.id === route.pageId);
    let body: Html;
    let title: string;
    let description: string;
    if (route.post) {
      const pc = route.post.content[route.locale] ?? route.post.content[site.defaultLocale]!;
      if (!route.post.content[route.locale]) ctx.usedFallback = true;
      body = renderPost(route.post, pc, ctx, basePath + (routes.find((r) => r.locale === route.locale && site.pages.find((p) => p.id === r.pageId)?.sections.some((s) => s.kind === "blog-index"))?.path ?? `${localePrefix(route.locale, site.defaultLocale, locales)}/`));
      title = `${pc.title} | ${site.business.name}`;
      description = pc.seoDescription || pc.excerpt;
    } else {
      body = html`${page!.sections.map((s, i) => renderSection(s, ctx, i))}`;
      const seo = page!.seo[route.locale] ?? page!.seo[site.defaultLocale];
      if (!page!.seo[route.locale]) ctx.usedFallback = true;
      title = seo?.title ?? site.business.name;
      description = seo?.description ?? "";
    }
    if (ctx.usedFallback && opts.mode === "live" && !opts.exportBuild) throw new Error(`Missing ${route.locale} content on ${route.path}`);
    if (ctx.usedFallback) warnings.push(`Fallback content used for ${route.path}`);
    const alternates = route.post
      ? locales.map((l) => ({ locale: l, path: postPath(site, route.post!, l, locales) })).filter((a): a is { locale: string; path: string } => !!a.path)
      : locales.map((l) => ({ locale: l, path: pagePath(site, page!, l, locales) }));
    const doc = layout({ site, ctx, route, body, title, description, alternates, opts, basePath, locales, cssPath, jsPath });
    files.push({ path: route.path.replace(/^\//, "") + "index.html", kind: "text", contentType: "text/html; charset=utf-8", content: doc });
  }

  // 404 page in default locale
  {
    const t = siteStrings(site.defaultLocale);
    const ctx: RenderContext = { site, locale: site.defaultLocale, mode: opts.mode, t, assetUrl, pageId: "404", postUrl: () => null, publicApi: null, usedFallback: false };
    const body = html`<section class="s"><div class="narrow"><h1>${t.notFoundTitle}</h1><p>${t.notFoundBody}</p><p><a class="btn" href="${raw(safeHref(basePath + "/"))}">${t.home}</a></p></div></section>`;
    files.push({
      path: "404.html",
      kind: "text",
      contentType: "text/html; charset=utf-8",
      content: layout({ site, ctx, route: { path: "/404", locale: site.defaultLocale, pageId: "404" }, body, title: `${t.notFoundTitle} | ${site.business.name}`, description: "", alternates: [], opts, basePath, locales, cssPath, jsPath }),
    });
  }

  if (opts.mode !== "edit") {
    files.push({ path: "robots.txt", kind: "text", contentType: "text/plain; charset=utf-8", content: robots(opts) });
    if (opts.mode === "live" && opts.canonicalOrigin) files.push({ path: "sitemap.xml", kind: "text", contentType: "application/xml; charset=utf-8", content: sitemap(routes, site, locales, opts.canonicalOrigin) });
    files.push({ path: "_headers", kind: "text", contentType: "text/plain; charset=utf-8", content: headersFile(opts) });
  }

  files.sort((a, b) => a.path.localeCompare(b.path));
  return { files, routes: routes.map((r) => ({ path: r.path, locale: r.locale, pageId: r.pageId, kind: r.post ? "post" : "page" })), warnings, rendererVersion: RENDERER_VERSION };
}

function renderPost(post: BlogPost, pc: NonNullable<BlogPost["content"][string]>, ctx: RenderContext, backHref: string): Html {
  const cover = post.coverAssetId ? ctx.assetUrl(post.coverAssetId) : null;
  const coverAsset = ctx.site.assets.find((a) => a.id === post.coverAssetId);
  return html`<article class="post"><div class="narrow">
    <p><a href="${raw(safeHref(backHref))}">← ${ctx.t.backToBlog}</a></p>
    <h1>${pc.title}</h1>
    <p class="meta">${ctx.t.published} <time datetime="${post.publishedAt}">${formatDate(post.publishedAt, ctx.locale)}</time></p>
    ${cover && coverAsset ? html`<figure><img src="${raw(safeHref(cover))}" alt="${coverAsset.alt[ctx.locale] ?? ""}" width="${coverAsset.width}" height="${coverAsset.height}" fetchpriority="high"></figure>` : ""}
    ${pc.body.map((b) => {
      switch (b.type) {
        case "p": return html`<p>${b.text}</p>`;
        case "h2": return html`<h2>${b.text}</h2>`;
        case "h3": return html`<h3>${b.text}</h3>`;
        case "quote": return html`<blockquote><p>${b.text}</p></blockquote>`;
        case "ul": return html`<ul>${b.items.map((i) => html`<li>${i}</li>`)}</ul>`;
        case "image": {
          const a = ctx.site.assets.find((x) => x.id === b.assetId);
          const src = ctx.assetUrl(b.assetId);
          return a && src ? html`<figure><img src="${raw(safeHref(src))}" alt="${a.alt[ctx.locale] ?? ""}" width="${a.width}" height="${a.height}" loading="lazy">${b.caption ? html`<figcaption>${b.caption}</figcaption>` : ""}</figure>` : "";
        }
      }
    })}
  </div></article>`;
}

interface LayoutArgs {
  site: Site;
  ctx: RenderContext;
  route: Route;
  body: Html;
  title: string;
  description: string;
  alternates: { locale: string; path: string }[];
  opts: RenderOptions;
  basePath: string;
  locales: string[];
  cssPath: string;
  jsPath: string;
}

function layout(a: LayoutArgs): string {
  const { site, ctx, route, opts, basePath } = a;
  const t = ctx.t;
  const dir = site.locales.find((l) => l.code === route.locale)?.dir ?? localeDir(route.locale);
  const live = opts.mode === "live";
  const canonical = live && opts.canonicalOrigin ? opts.canonicalOrigin + route.path : null;
  const logo = site.logoAssetId ? ctx.assetUrl(site.logoAssetId) : null;
  const logoAsset = site.assets.find((x) => x.id === site.logoAssetId);
  const navPages = site.pages.filter((p) => p.showInNav);
  const homePath = basePath + pagePath(site, site.pages[0]!, route.locale, a.locales);
  const nav =
    navPages.length > 1
      ? html`<button class="menu-btn" type="button" aria-expanded="false" aria-controls="primary-nav">${t.menu}</button>
      <nav class="primary" id="primary-nav" aria-label="${t.menu}"><ul>${navPages.map((p) => {
        const href = basePath + pagePath(site, p, route.locale, a.locales);
        const label = p.navLabel[route.locale] ?? p.navLabel[site.defaultLocale] ?? p.id;
        return html`<li><a href="${raw(safeHref(href))}"${p.id === route.pageId ? raw(' aria-current="page"') : raw("")}>${label}</a></li>`;
      })}</ul></nav>`
      : raw("");
  const langs =
    a.alternates.length > 1
      ? html`<ul class="lang" aria-label="${t.language}">${a.alternates.map(
          (alt) => html`<li><a href="${raw(safeHref(basePath + alt.path))}" hreflang="${alt.locale}" lang="${alt.locale}" title="${nativeLabel(alt.locale)}"${alt.locale === route.locale ? raw(' aria-current="true"') : raw("")}><span class="lang-long">${nativeLabel(alt.locale)}</span><span class="lang-short" aria-hidden="true">${alt.locale.split("-")[0]!.toUpperCase()}</span></a></li>`,
        )}</ul>`
      : raw("");
  const footerText = site.footer[route.locale]?.text ?? site.footer[site.defaultLocale]?.text ?? "";
  const year = "2026"; // deterministic output; platform updates on re-render
  const consent = live && site.privacy.analytics === "aggregate" && site.privacy.consentBanner;
  const robotsMeta = live ? "" : `<meta name="robots" content="noindex,nofollow">`;
  const hreflangs = live && opts.canonicalOrigin ? a.alternates.map((alt) => `<link rel="alternate" hreflang="${esc(alt.locale)}" href="${esc(opts.canonicalOrigin + alt.path)}">`).join("") + (a.alternates.length ? `<link rel="alternate" hreflang="x-default" href="${esc(opts.canonicalOrigin + a.alternates[0]!.path)}">` : "") : "";
  const editAttrs = opts.mode === "edit" && opts.editorParentOrigin ? ` data-sf-edit="1" data-sf-parent-origin="${esc(opts.editorParentOrigin)}"` : "";
  const dataAttrs = ` data-sf-mode="${esc(opts.mode)}" data-sf-site="${esc(opts.siteId)}"${opts.publicApiOrigin ? ` data-sf-api="${esc(opts.publicApiOrigin)}"` : ""} data-sf-analytics="${esc(site.privacy.analytics)}" data-sf-consent="${consent ? "true" : "false"}"${editAttrs}`;
  return `<!doctype html>
<html lang="${esc(route.locale)}" dir="${dir}"${dataAttrs}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(a.title)}</title>
${a.description ? `<meta name="description" content="${esc(a.description)}">` : ""}
${robotsMeta}
${canonical ? `<link rel="canonical" href="${esc(canonical)}">` : ""}${hreflangs}
<meta property="og:title" content="${esc(a.title)}">
${a.description ? `<meta property="og:description" content="${esc(a.description)}">` : ""}
<meta property="og:type" content="website">
<meta property="og:locale" content="${esc(route.locale.replace("-", "_"))}">
<meta name="theme-color" content="${esc(site.theme.colors.primary)}">
<link rel="icon" href="${esc(basePath)}/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="${esc(basePath)}/${esc(a.cssPath)}">
<link rel="preload" href="${esc(basePath)}/assets/fonts/${esc(fontFile(site.theme.fonts.heading, "latin"))}" as="font" type="font/woff2" crossorigin>
<script src="${esc(basePath)}/${esc(a.jsPath)}" defer></script>${opts.mode === "edit" ? `\n<script src="${esc(basePath)}/assets/editor.js" defer></script>` : ""}
</head>
<body>
<a class="skip" href="#main">${esc(t.skip)}</a>
${live ? "" : `<div class="demo-banner" role="note"><strong>DEMO</strong> ${esc(t.demoBanner)}</div>`}
${ctx.usedFallback ? `<div class="fallback-note" role="note">${esc(t.translationFallback)}</div>` : ""}
<header class="site"><div class="wrap bar">
<a class="brand" href="${safeHref(homePath)}">${logo && logoAsset ? `<img src="${safeHref(logo)}" alt="" width="${logoAsset.width}" height="${logoAsset.height}">` : ""}<span>${esc(site.business.name)}</span></a>
${nav.value}
${langs.value}
</div></header>
<main id="main">
${a.body.value}
</main>
<footer class="site"><div class="wrap cols">
<div><p><strong>${esc(site.business.name)}</strong></p>${footerText ? `<p>${esc(footerText)}</p>` : ""}<p>© ${year} ${esc(site.business.name)}</p></div>
<div>${site.privacy.policyUrl ? `<p><a href="${safeHref(site.privacy.policyUrl)}">Privacy</a></p>` : ""}<p>${esc(t.poweredBy)}</p></div>
</div></footer>
${consent ? `<div id="consent" class="demo-banner" hidden role="dialog" aria-label="Analytics consent"><span>Allow anonymous, cookie-free visit statistics?</span> <button type="button" class="btn" data-yes>Yes</button> <button type="button" class="btn secondary" data-no>No</button></div>` : ""}
</body>
</html>`;
}

function robots(opts: RenderOptions): string {
  if (opts.mode !== "live") return "User-agent: *\nDisallow: /\n";
  return `User-agent: *\nAllow: /\n${opts.canonicalOrigin ? `Sitemap: ${opts.canonicalOrigin}/sitemap.xml\n` : ""}`;
}

function sitemap(routes: Route[], site: Site, locales: string[], origin: string): string {
  const urls = routes
    .filter((r) => r.locale === site.defaultLocale || locales.includes(r.locale))
    .map((r) => `<url><loc>${esc(origin + r.path)}</loc></url>`)
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>`;
}

export function sitePolicy(opts: Pick<RenderOptions, "mode" | "publicApiOrigin" | "frameAncestor">): string {
  const api = opts.publicApiOrigin ?? "";
  const frame = opts.mode === "live" ? "'none'" : opts.frameAncestor ? opts.frameAncestor : "'none'";
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self'",
    "font-src 'self'",
    `connect-src 'self'${api ? " " + api : ""}`,
    `form-action 'self'${api ? " " + api : ""}`,
    `frame-ancestors ${frame}`,
    "base-uri 'none'",
    "object-src 'none'",
  ].join("; ");
}

function headersFile(opts: RenderOptions): string {
  const lines = [
    "/*",
    `  Content-Security-Policy: ${sitePolicy(opts)}`,
    "  X-Content-Type-Options: nosniff",
    "  Referrer-Policy: strict-origin-when-cross-origin",
    "  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()",
    "  Cross-Origin-Opener-Policy: same-origin",
  ];
  if (opts.mode === "live") lines.push("  Strict-Transport-Security: max-age=31536000");
  else lines.push("  X-Robots-Tag: noindex, nofollow");
  lines.push("/assets/*", "  Cache-Control: public, max-age=31536000, immutable");
  return lines.join("\n") + "\n";
}
