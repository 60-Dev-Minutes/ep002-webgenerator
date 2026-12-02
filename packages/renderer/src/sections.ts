import type { Section, SectionOf, Site, BlogPost } from "@siteforge/contracts";
import type { SectionContentOf } from "@siteforge/contracts";
import { formatDate, type SiteStringKey } from "@siteforge/i18n";
import { html, raw, safeHref, esc, type Html } from "./escape.js";
import { ICONS, SOCIAL_ICONS } from "./icons.js";

export interface RenderContext {
  site: Site;
  locale: string;
  mode: "demo" | "live" | "edit";
  t: Record<SiteStringKey, string>;
  assetUrl: (assetId: string) => string | null;
  pageId: string;
  /** Returns the URL of a blog post in the current locale (or null if not available). */
  postUrl: (post: BlogPost) => string | null;
  publicApi: { origin: string; siteId: string } | null;
  usedFallback: boolean;
}

type ContentOf<K extends Section["kind"]> = SectionContentOf<K>;

export function contentFor<K extends Section["kind"]>(section: SectionOf<K>, ctx: RenderContext): ContentOf<K> | null {
  const map = section.content as Record<string, ContentOf<K>>;
  const own = map[ctx.locale];
  if (own) return own;
  const fallback = map[ctx.site.defaultLocale];
  if (fallback) ctx.usedFallback = true;
  return fallback ?? null;
}

const f = (ctx: RenderContext, field: string) => (ctx.mode === "edit" ? raw(` data-sf-field="${esc(field)}"`) : raw(""));
const isPlaceholder = (s: Section, field: string) => s.provenance[field] === "placeholder";
const ph = (s: Section, field: string) => (isPlaceholder(s, field) ? raw(` class="placeholder" title="Placeholder"`) : raw(""));

function img(ctx: RenderContext, assetId: string | undefined, opts: { eager?: boolean; field?: string; sizes?: string } = {}): Html {
  if (!assetId) return raw("");
  const asset = ctx.site.assets.find((a) => a.id === assetId);
  const src = ctx.assetUrl(assetId);
  if (!asset || !src) return raw("");
  const alt = asset.alt[ctx.locale] ?? asset.alt[ctx.site.defaultLocale] ?? "";
  return html`<img src="${raw(safeHref(src))}" alt="${alt}" width="${asset.width}" height="${asset.height}" ${raw(opts.eager ? 'fetchpriority="high"' : 'loading="lazy"')} decoding="async"${opts.field ? f(ctx, opts.field) : raw("")}>`;
}

function cta(ctx: RenderContext, c: { label: string; href: string } | undefined, cls: string, field: string): Html {
  if (!c) return raw("");
  return html`<a class="${cls}" href="${raw(safeHref(c.href))}"${f(ctx, field)}>${c.label}</a>`;
}

function hero(s: SectionOf<"hero">, ctx: RenderContext): Html {
  const c = contentFor(s, ctx);
  if (!c) return raw("");
  const media = c.image ? html`<div class="media">${img(ctx, c.image.assetId, { eager: true, field: "image" })}</div>` : raw("");
  const text = html`<div>
      ${c.eyebrow ? html`<p class="eyebrow"${f(ctx, "eyebrow")}>${c.eyebrow}</p>` : ""}
      <h1${f(ctx, "heading")}${ph(s, "heading")}>${c.heading}</h1>
      ${c.subheading ? html`<p class="lead"${f(ctx, "subheading")}${ph(s, "subheading")}>${c.subheading}</p>` : ""}
      <div class="ctas">${cta(ctx, c.primaryCta, "btn", "primaryCta")}${cta(ctx, c.secondaryCta, "btn secondary", "secondaryCta")}</div>
    </div>`;
  const inner = s.variant === "split" ? html`<div class="grid">${text}${media}</div>` : html`${text}${media}`;
  return html`<section class="s hero ${s.variant}" id="${s.id}"><div class="wrap">${inner}</div></section>`;
}

function about(s: SectionOf<"about">, ctx: RenderContext): Html {
  const c = contentFor(s, ctx);
  if (!c) return raw("");
  const paras = c.body.split(/\n{2,}/).filter(Boolean).map((p) => html`<p>${p}</p>`);
  const text = html`<div><h2${f(ctx, "heading")}>${c.heading}</h2><div${f(ctx, "body")}${ph(s, "body")}>${paras}</div></div>`;
  if (s.variant === "text-only" || !c.image) return html`<section class="s about" id="${s.id}"><div class="narrow">${text}</div></section>`;
  return html`<section class="s about ${s.variant}" id="${s.id}"><div class="wrap grid"><div class="media">${img(ctx, c.image.assetId, { field: "image" })}</div>${text}</div></section>`;
}

function services(s: SectionOf<"services">, ctx: RenderContext, alt: boolean): Html {
  const c = contentFor(s, ctx);
  if (!c) return raw("");
  const head = html`<h2${f(ctx, "heading")}>${c.heading}</h2>${c.intro ? html`<p class="lead"${f(ctx, "intro")}>${c.intro}</p>` : ""}`;
  const items =
    s.variant === "list"
      ? html`<ul class="list-items">${c.items.map(
          (it, i) => html`<li><div><h3${f(ctx, `items.${i}.title`)}>${it.title}</h3><p${f(ctx, `items.${i}.description`)}>${it.description}</p></div>${it.priceNote ? html`<span class="price-note">${it.priceNote}</span>` : ""}</li>`,
        )}</ul>`
      : html`<div class="cards">${c.items.map(
          (it, i) => html`<article class="card">${it.icon ? html`<div class="icon" aria-hidden="true">${raw(ICONS[it.icon])}</div>` : ""}<h3${f(ctx, `items.${i}.title`)}>${it.title}</h3><p${f(ctx, `items.${i}.description`)}>${it.description}</p>${it.priceNote ? html`<p class="price-note">${it.priceNote}</p>` : ""}</article>`,
        )}</div>`;
  return html`<section class="s services ${alt ? "alt" : ""}" id="${s.id}"><div class="wrap">${head}${items}</div></section>`;
}

function features(s: SectionOf<"features">, ctx: RenderContext, alt: boolean): Html {
  const c = contentFor(s, ctx);
  if (!c) return raw("");
  const head = html`<h2${f(ctx, "heading")}>${c.heading}</h2>${c.intro ? html`<p class="lead"${f(ctx, "intro")}>${c.intro}</p>` : ""}`;
  // "steps": an ordered process (e.g. quote → plan → build → handover). Real <ol> so the order is announced.
  const body =
    s.variant === "steps"
      ? html`<ol class="steps">${c.items.map(
          (it, i) => html`<li><span class="step-n" aria-hidden="true">${String(i + 1)}</span><div><h3${f(ctx, `items.${i}.title`)}>${it.title}</h3><p${f(ctx, `items.${i}.description`)}>${it.description}</p></div></li>`,
        )}</ol>`
      : html`<div class="cards">${c.items.map(
          (it, i) => html`<article class="card"><h3${f(ctx, `items.${i}.title`)}>${it.title}</h3><p${f(ctx, `items.${i}.description`)}>${it.description}</p></article>`,
        )}</div>`;
  return html`<section class="s features ${s.variant === "steps" ? "steps-variant" : ""} ${alt ? "alt" : ""}" id="${s.id}"><div class="wrap">${head}${body}</div></section>`;
}

function gallery(s: SectionOf<"gallery">, ctx: RenderContext, alt: boolean): Html {
  const c = contentFor(s, ctx);
  if (!c) return raw("");
  return html`<section class="s gallery-s ${alt ? "alt" : ""}" id="${s.id}"><div class="wrap"><h2${f(ctx, "heading")}>${c.heading}</h2>${c.intro ? html`<p class="lead">${c.intro}</p>` : ""}<ul class="gallery ${s.variant}">${c.images.map(
    (im) => {
      // AI-generated gallery images are examples, never presented as the business's own work.
      const example = ctx.site.assets.find((a) => a.id === im.assetId)?.kind === "generated";
      return html`<li><figure>${img(ctx, im.assetId)}${im.caption || example ? html`<figcaption>${example ? html`<span class="example-flag">${ctx.t.exampleImage}</span> ` : ""}${im.caption ?? ""}</figcaption>` : ""}</figure></li>`;
    },
  )}</ul></div></section>`;
}

function testimonials(s: SectionOf<"testimonials">, ctx: RenderContext, alt: boolean): Html {
  const c = contentFor(s, ctx);
  if (!c) return raw("");
  const items = s.variant === "single" ? c.items.slice(0, 1) : c.items;
  return html`<section class="s testimonials ${alt ? "alt" : ""}" id="${s.id}"><div class="wrap"><h2${f(ctx, "heading")}>${c.heading}</h2><div class="cards">${items.map(
    (it, i) => html`<figure class="card t-card"><blockquote><p${f(ctx, `items.${i}.quote`)}>“${it.quote}”</p></blockquote><figcaption><footer>${it.author}${it.role ? html`<span>${it.role}</span>` : ""}</footer>${it.isSample ? html`<span class="sample-flag">${ctx.t.sampleTestimonial}</span>` : ""}</figcaption></figure>`,
  )}</div></div></section>`;
}

function pricing(s: SectionOf<"pricing">, ctx: RenderContext, alt: boolean): Html {
  const c = contentFor(s, ctx);
  if (!c) return raw("");
  return html`<section class="s pricing ${alt ? "alt" : ""}" id="${s.id}"><div class="wrap"><h2${f(ctx, "heading")}>${c.heading}</h2>${c.intro ? html`<p class="lead">${c.intro}</p>` : ""}<div class="cards">${c.tiers.map(
    (t, i) => html`<article class="card tier ${t.highlighted ? "hl" : ""}"><h3${f(ctx, `tiers.${i}.name`)}>${t.name}</h3><p><span class="amount"${f(ctx, `tiers.${i}.price`)}>${t.price}</span>${t.period ? html` <span class="price-note">${t.period}</span>` : ""}</p><ul>${t.features.map((x) => html`<li>${x}</li>`)}</ul>${cta(ctx, t.cta, "btn", `tiers.${i}.cta`)}</article>`,
  )}</div>${c.disclaimer ? html`<p class="price-note disclaimer">${c.disclaimer}</p>` : ""}</div></section>`;
}

function faq(s: SectionOf<"faq">, ctx: RenderContext, alt: boolean): Html {
  const c = contentFor(s, ctx);
  if (!c) return raw("");
  return html`<section class="s faq ${s.variant} ${alt ? "alt" : ""}" id="${s.id}"><div class="${s.variant === "two-column" ? "wrap" : "narrow"}"><h2${f(ctx, "heading")}>${c.heading}</h2><div class="faq-list">${c.items.map(
    (it, i) => html`<details><summary${f(ctx, `items.${i}.question`)}>${it.question}</summary><p${f(ctx, `items.${i}.answer`)}>${it.answer}</p></details>`,
  )}</div></div></section>`;
}

function contact(s: SectionOf<"contact">, ctx: RenderContext, alt: boolean): Html {
  const c = contentFor(s, ctx);
  if (!c) return raw("");
  const b = ctx.site.business;
  const details = html`<dl>
    ${b.email ? html`<dt>${ctx.t.email}</dt><dd><a href="${raw(safeHref("mailto:" + b.email))}">${b.email}</a></dd>` : ""}
    ${b.phone ? html`<dt>${ctx.t.phone}</dt><dd><a href="${raw(safeHref("tel:" + b.phone.replace(/[^+\d]/g, "")))}">${b.phone}</a></dd>` : ""}
    ${b.address ? html`<dt>${ctx.t.openMap}</dt><dd>${b.address}</dd>` : ""}
  </dl>`;
  const live = ctx.mode === "live" && ctx.publicApi;
  const action = live ? `${ctx.publicApi!.origin}/api/v1/public/sites/${encodeURIComponent(ctx.publicApi!.siteId)}/enquiries` : "#";
  const field = (name: "name" | "email" | "phone" | "message") => {
    const id = `${s.id}-${name}`;
    const label = ctx.t[name];
    if (name === "message") return html`<label for="${id}">${label} <span class="visually-hidden">(${ctx.t.required})</span><textarea id="${id}" name="message" required maxlength="4000"></textarea></label>`;
    const type = name === "email" ? "email" : name === "phone" ? "tel" : "text";
    const auto = name === "email" ? "email" : name === "phone" ? "tel" : "name";
    const required = name !== "phone";
    return html`<label for="${id}">${label}${required ? html` <span class="visually-hidden">(${ctx.t.required})</span>` : ""}<input id="${id}" name="${name}" type="${type}" autocomplete="${auto}" maxlength="254" ${raw(required ? "required" : "")}></label>`;
  };
  // Live sites without a platform intake (exported for self-hosting) get no form: contact details only.
  const form = c.showForm && !(ctx.mode === "live" && !ctx.publicApi)
    ? html`<form class="enquiry" method="post" action="${raw(safeHref(action))}" data-sf-form="${live ? "live" : "preview"}" data-locale="${ctx.locale}" novalidate>
        ${live ? "" : html`<p class="notice">${ctx.t.formPreview}</p>`}
        ${c.fields.map(field)}
        <div class="hp" aria-hidden="true"><label>Website<input name="website" tabindex="-1" autocomplete="off"></label></div>
        <label class="consent"><input type="checkbox" name="consent" value="yes" required><span${f(ctx, "consentText")}>${c.consentText}</span></label>
        <button class="btn" type="submit"${f(ctx, "submitLabel")}>${c.submitLabel}</button>
        <p class="form-status" role="status" aria-live="polite" data-success="${c.successMessage}" data-error="${ctx.t.formError}" data-sending="${ctx.t.formSending}" data-preview="${ctx.t.formPreview}"></p>
      </form>`
    : raw("");
  return html`<section class="s contact ${s.variant} ${alt ? "alt" : ""}" id="${s.id}"><div class="wrap grid"><div><h2${f(ctx, "heading")}>${c.heading}</h2>${c.intro ? html`<p class="lead"${f(ctx, "intro")}>${c.intro}</p>` : ""}${details}</div><div>${form}</div></div></section>`;
}

function map(s: SectionOf<"map">, ctx: RenderContext, alt: boolean): Html {
  const c = contentFor(s, ctx);
  if (!c) return raw("");
  const url = c.mapUrl ?? ctx.site.business.mapUrl;
  return html`<section class="s map ${alt ? "alt" : ""}" id="${s.id}"><div class="wrap"><div class="map-card"><div><h2${f(ctx, "heading")}>${c.heading}</h2>${c.addressLabel ?? ctx.site.business.address ? html`<p>${c.addressLabel ?? ctx.site.business.address}</p>` : ""}</div>${url ? html`<a class="btn" href="${raw(safeHref(url))}" rel="noopener noreferrer" target="_blank">${ctx.t.openMap}</a>` : ""}</div></div></section>`;
}

function social(s: SectionOf<"social">, ctx: RenderContext, alt: boolean): Html {
  const c = contentFor(s, ctx);
  if (!c || ctx.site.business.social.length === 0) return raw("");
  return html`<section class="s social ${alt ? "alt" : ""}" id="${s.id}"><div class="wrap"><h2${f(ctx, "heading")}>${c.heading}</h2><ul>${ctx.site.business.social.map(
    (x) => html`<li><a href="${raw(safeHref(x.url))}" rel="noopener noreferrer me" target="_blank">${raw(SOCIAL_ICONS[x.network])}<span>${x.network === "x" ? "X" : x.network.charAt(0).toUpperCase() + x.network.slice(1)}</span></a></li>`,
  )}</ul></div></section>`;
}

function ctaSection(s: SectionOf<"cta">, ctx: RenderContext): Html {
  const c = contentFor(s, ctx);
  if (!c) return raw("");
  return html`<section class="s cta" id="${s.id}"><div class="wrap"><div class="cta-band"><div><h2${f(ctx, "heading")}>${c.heading}</h2>${c.body ? html`<p${f(ctx, "body")}>${c.body}</p>` : ""}</div>${cta(ctx, c.cta, "btn", "cta")}</div></div></section>`;
}

function blogIndex(s: SectionOf<"blog-index">, ctx: RenderContext, alt: boolean): Html {
  const c = contentFor(s, ctx);
  if (!c || !ctx.site.blog.enabled) return raw("");
  const posts = [...ctx.site.blog.posts].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)).slice(0, c.limit);
  return html`<section class="s blog-index ${alt ? "alt" : ""}" id="${s.id}"><div class="wrap"><h2${f(ctx, "heading")}>${c.heading}</h2>${c.intro ? html`<p class="lead">${c.intro}</p>` : ""}<div class="posts ${s.variant}">${posts.map((p) => {
    const pc = p.content[ctx.locale] ?? p.content[ctx.site.defaultLocale];
    const url = ctx.postUrl(p);
    if (!pc || !url) return "";
    return html`<article class="card post-card"><a href="${raw(safeHref(url))}">${p.coverAssetId ? img(ctx, p.coverAssetId) : ""}<time datetime="${p.publishedAt}">${formatDate(p.publishedAt, ctx.locale)}</time><h3>${pc.title}</h3></a><p>${pc.excerpt}</p></article>`;
  })}</div></div></section>`;
}

export function renderSection(section: Section, ctx: RenderContext, index: number): Html {
  if (!section.visible && ctx.mode !== "edit") return raw("");
  const alt = index % 2 === 1;
  let out: Html;
  switch (section.kind) {
    case "hero": out = hero(section, ctx); break;
    case "about": out = about(section, ctx); break;
    case "services": out = services(section, ctx, alt); break;
    case "features": out = features(section, ctx, alt); break;
    case "gallery": out = gallery(section, ctx, alt); break;
    case "testimonials": out = testimonials(section, ctx, alt); break;
    case "pricing": out = pricing(section, ctx, alt); break;
    case "faq": out = faq(section, ctx, alt); break;
    case "contact": out = contact(section, ctx, alt); break;
    case "map": out = map(section, ctx, alt); break;
    case "social": out = social(section, ctx, alt); break;
    case "cta": out = ctaSection(section, ctx); break;
    case "blog-index": out = blogIndex(section, ctx, alt); break;
  }
  if (ctx.mode === "edit") {
    // Mark the section root for the visual editor bridge (first tag only).
    const marker = ` data-sf-section="${esc(ctx.pageId)}/${esc(section.id)}"${section.visible ? "" : ' data-sf-hidden="true"'}`;
    return raw(out.value.replace(/^<section/, `<section${marker}`));
  }
  return out;
}
