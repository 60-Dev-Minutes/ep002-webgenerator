import type { Theme, TemplateFamily } from "@siteforge/contracts";
import { ensureContrast, mix, onColor } from "./color.js";
import { fontFaceCss, fontStack } from "./fonts.js";

const RADIUS = { none: "0", sm: "4px", md: "10px", lg: "18px", pill: "999px" } as const;
const DENSITY = { compact: "3.5rem", regular: "5rem", airy: "7rem" } as const;

/** Effective, contrast-corrected palette used both on sites and in the brand kit. */
export function effectivePalette(theme: Theme) {
  const c = theme.colors;
  const text = ensureContrast(c.text, c.background, 7);
  const muted = ensureContrast(c.muted, c.background, 4.5);
  const primary = c.primary;
  const onPrimary = onColor(primary);
  const link = ensureContrast(primary, c.background, 4.5);
  const surfaceText = ensureContrast(c.text, c.surface, 4.5);
  const accentOnBg = ensureContrast(c.accent, c.background, 4.5); // eyebrow text is small: WCAG AA 4.5:1
  return { ...c, text, muted, onPrimary, link, surfaceText, accentOnBg, onSecondary: onColor(c.secondary), border: mix(c.background, c.text, 0.14) };
}

export function themeCss(theme: Theme, assetBase: string): string {
  const p = effectivePalette(theme);
  const s = theme.typeScale;
  const vars = {
    "--c-primary": p.primary,
    "--c-on-primary": p.onPrimary,
    "--c-secondary": p.secondary,
    "--c-on-secondary": p.onSecondary,
    "--c-accent": p.accent,
    "--c-accent-fg": p.accentOnBg,
    "--c-bg": p.background,
    "--c-surface": p.surface,
    "--c-surface-text": p.surfaceText,
    "--c-text": p.text,
    "--c-muted": p.muted,
    "--c-link": p.link,
    "--c-border": p.border,
    "--f-heading": fontStack(theme.fonts.heading),
    "--f-body": fontStack(theme.fonts.body),
    "--radius": RADIUS[theme.radius],
    "--btn-radius": theme.buttonStyle === "pill" ? "999px" : RADIUS[theme.radius],
    "--section-pad": DENSITY[theme.density],
    "--fs-1": `${(s ** 4).toFixed(3)}rem`,
    "--fs-2": `${(s ** 3).toFixed(3)}rem`,
    "--fs-3": `${(s ** 2).toFixed(3)}rem`,
    "--fs-4": `${s.toFixed(3)}rem`,
  };
  const rootVars = Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(";");
  return `${fontFaceCss([theme.fonts.heading, theme.fonts.body], assetBase)}\n:root{${rootVars}}`;
}

/** Shared base stylesheet: semantic, responsive, uses logical properties so RTL works. */
export const BASE_CSS = String.raw`
*,*::before,*::after{box-sizing:border-box}
html{-webkit-text-size-adjust:100%;scroll-behavior:smooth}
@media (prefers-reduced-motion:reduce){html{scroll-behavior:auto}*{transition:none!important;animation:none!important}}
body{margin:0;font-family:var(--f-body);font-size:1.0625rem;line-height:1.65;color:var(--c-text);background:var(--c-bg);overflow-wrap:break-word}
img{max-width:100%;height:auto;display:block}
a{color:var(--c-link)}
a:focus-visible,button:focus-visible,input:focus-visible,textarea:focus-visible,summary:focus-visible,select:focus-visible{outline:3px solid var(--c-accent);outline-offset:3px}
h1,h2,h3{font-family:var(--f-heading);line-height:1.15;margin:0 0 .6em;letter-spacing:-.01em;hyphens:manual;overflow-wrap:break-word;text-wrap:balance}
@media (max-width:480px){h1,h2,h3{hyphens:auto;overflow-wrap:anywhere}}
h1{font-size:clamp(2.1rem,6vw,var(--fs-1))}h2{font-size:clamp(1.6rem,4vw,var(--fs-2))}h3{font-size:var(--fs-4)}
p{margin:0 0 1em}
.wrap{inline-size:min(1160px,100% - 2.5rem);margin-inline:auto}
.narrow{inline-size:min(760px,100% - 2.5rem);margin-inline:auto}
.skip{position:absolute;inset-inline-start:-9999px;inset-block-start:0}
.skip:focus{inset-inline-start:1rem;inset-block-start:1rem;z-index:100;background:var(--c-bg);padding:.5rem 1rem}
.demo-banner{background:#1F2937;color:#F9FAFB;font-size:.85rem;text-align:center;padding:.45rem 1rem}
.demo-banner strong{color:#FDE68A}
header.site{position:sticky;inset-block-start:0;z-index:20;background:color-mix(in srgb,var(--c-bg) 92%,transparent);backdrop-filter:blur(8px);border-block-end:1px solid var(--c-border)}
header.site .bar{display:flex;align-items:center;gap:1rem;min-block-size:4.25rem}
.brand{display:flex;align-items:center;gap:.6rem;font-family:var(--f-heading);font-weight:700;font-size:1.2rem;color:var(--c-text);text-decoration:none;margin-inline-end:auto}
.brand img{block-size:2.25rem;inline-size:auto}
nav.primary ul{display:flex;gap:1.25rem;list-style:none;margin:0;padding:0}
nav.primary a{color:var(--c-text);text-decoration:none;font-weight:500}
nav.primary a[aria-current=page]{color:var(--c-link);text-decoration:underline;text-underline-offset:.35em}
.lang{display:flex;gap:.25rem;list-style:none;margin:0;padding:0;font-size:.9rem}
.lang a{display:inline-block;padding:.2rem .5rem;border-radius:var(--radius);text-decoration:none;color:var(--c-muted);border:1px solid transparent}
.lang-short{display:none}
.lang a[aria-current=true]{color:var(--c-text);border-color:var(--c-border)}
.menu-btn{display:none;background:none;border:1px solid var(--c-border);border-radius:var(--radius);padding:.45rem .7rem;color:var(--c-text);font:inherit}
@media (max-width:820px){
 .menu-btn{display:inline-block}
 .brand{font-size:1rem;min-inline-size:0}
 .brand span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
 .lang-long{display:none}
 .lang-short{display:inline}
 nav.primary{position:absolute;inset-inline:0;inset-block-start:100%;background:var(--c-bg);border-block-end:1px solid var(--c-border);display:none}
 nav.primary.open{display:block}
 nav.primary ul{flex-direction:column;padding:1rem 1.25rem;gap:.9rem}
}
.btn{display:inline-flex;align-items:center;gap:.5rem;padding:.8rem 1.35rem;border-radius:var(--btn-radius);font-weight:600;text-decoration:none;border:2px solid var(--c-primary);background:var(--c-primary);color:var(--c-on-primary);cursor:pointer;font:inherit;font-weight:600}
.btn.secondary{background:transparent;color:var(--c-text);border-color:var(--c-border)}
.btn.outline-style{background:transparent;color:var(--c-link)}
section.s{padding-block:var(--section-pad)}
section.s.alt{background:var(--c-surface);color:var(--c-surface-text)}
.eyebrow{text-transform:uppercase;letter-spacing:.14em;font-size:.8rem;font-weight:700;color:var(--c-accent-fg)}
.lead{font-size:1.2rem;color:var(--c-muted);max-inline-size:60ch}
.hero{padding-block:calc(var(--section-pad) * 1.1)}
.hero .ctas{display:flex;flex-wrap:wrap;gap:.75rem;margin-block-start:1.5rem}
.hero.split .grid{display:grid;grid-template-columns:1.1fr .9fr;gap:3rem;align-items:center}
.hero.centered{text-align:center}.hero.centered .lead{margin-inline:auto}.hero.centered .ctas{justify-content:center}
.hero.full-bleed{background:var(--c-primary);color:var(--c-on-primary)}.hero.full-bleed .lead,.hero.full-bleed .eyebrow{color:inherit;opacity:.9}
.hero.full-bleed .btn{background:var(--c-on-primary);color:var(--c-primary);border-color:var(--c-on-primary)}
.hero.full-bleed .btn.secondary{background:transparent;color:var(--c-on-primary)}
.hero.stacked .media{margin-block-start:2.5rem}
.hero .media img,.about img{border-radius:var(--radius);inline-size:100%;object-fit:cover}
.hero.stacked .media img,.hero.full-bleed .media img,.hero.centered .media img{max-block-size:440px}
.hero.full-bleed .media,.hero.centered .media{margin-block-start:2.5rem}
@media (max-width:820px){.hero.split .grid{grid-template-columns:1fr}}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:1.25rem;margin-block-start:2rem}
.card{background:var(--c-bg);color:var(--c-text);border:1px solid var(--c-border);border-radius:var(--radius);padding:1.5rem}
section.alt .card{background:var(--c-bg)}
.card h3{margin-block-end:.4em}.card p{color:var(--c-muted);margin:0}
.steps{list-style:none;padding:0;margin:2rem 0 0;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,180px),1fr));gap:1.5rem}
.steps li{display:flex;gap:1rem;align-items:flex-start}
.step-n{flex:none;display:grid;place-items:center;inline-size:2.5rem;block-size:2.5rem;border-radius:999px;background:var(--c-primary);color:var(--c-on-primary);font-family:var(--f-heading);font-weight:700;font-size:1.1rem}
.steps h3{margin-block:.35em .3em}.steps p{color:var(--c-muted);margin:0}
.about p,.faq p,.cta p,.blog p{max-inline-size:70ch}
.icon{inline-size:2.25rem;block-size:2.25rem;border-radius:var(--radius);display:grid;place-items:center;background:var(--c-primary);color:var(--c-on-primary);margin-block-end:1rem}
.list-items{list-style:none;padding:0;margin:2rem 0 0;display:grid;gap:1rem}
.list-items li{display:grid;grid-template-columns:1fr auto;gap:1rem;padding-block:1rem;border-block-end:1px solid var(--c-border)}
.price-note{color:var(--c-muted);white-space:nowrap}
.about .grid{display:grid;grid-template-columns:1fr 1fr;gap:3rem;align-items:center}
.about.image-right .media{order:2}
@media (max-width:820px){.about .grid{grid-template-columns:1fr}.about.image-right .media{order:0}}
.gallery{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:1rem;margin:2rem 0 0;padding:0;list-style:none}
.gallery figure{margin:0}.gallery img{border-radius:var(--radius);aspect-ratio:4/3;object-fit:cover;inline-size:100%}
.gallery figcaption{font-size:.9rem;color:var(--c-muted);margin-block-start:.4rem}
blockquote{margin:0}
.t-card blockquote p{font-size:1.1rem}
.t-card footer{margin-block-start:1rem;font-weight:600}
.t-card footer span{display:block;font-weight:400;color:var(--c-muted);font-size:.9rem}
.example-flag{display:inline-block;font-size:.72rem;font-weight:600;background:#FEF3C7;color:#78350F;padding:.1rem .45rem;border-radius:4px;margin-inline-end:.35rem;vertical-align:.1em}
.sample-flag{display:inline-block;margin-block-start:.75rem;font-size:.78rem;background:#FEF3C7;color:#78350F;padding:.15rem .5rem;border-radius:4px}
.pricing .tier{display:flex;flex-direction:column;gap:.75rem}
.pricing .tier.hl{border:2px solid var(--c-primary)}
.pricing .amount{font-family:var(--f-heading);font-size:var(--fs-2);font-weight:700;color:var(--c-text)}
.pricing ul{padding-inline-start:1.1rem;margin:0;color:var(--c-muted)}
.pricing .disclaimer{margin-block-start:1rem;white-space:normal}
.pricing .tier .btn{margin-block-start:auto;align-self:flex-start}
.faq details{border-block-end:1px solid var(--c-border);padding-block:1rem}
.faq summary{cursor:pointer;font-weight:600;font-size:1.05rem}
.faq details p{margin-block:.75rem 0;color:var(--c-muted)}
.faq.two-column .faq-list{display:grid;grid-template-columns:1fr 1fr;gap:0 2.5rem}
@media (max-width:820px){.faq.two-column .faq-list{grid-template-columns:1fr}}
.contact .grid{display:grid;grid-template-columns:1fr 1.2fr;gap:3rem}
.contact.stacked .grid{grid-template-columns:1fr}
@media (max-width:820px){.contact .grid{grid-template-columns:1fr}}
.contact dl{margin:1.5rem 0 0}.contact dt{font-weight:600}.contact dd{margin:0 0 1rem;color:var(--c-muted)}
form.enquiry{display:grid;gap:1rem}
form.enquiry label{display:grid;gap:.35rem;font-weight:600;font-size:.95rem}
form.enquiry input,form.enquiry textarea{font:inherit;padding:.75rem .9rem;border-radius:var(--radius);border:1px solid color-mix(in srgb,var(--c-text) 35%,transparent);background:var(--c-bg);color:var(--c-text)}
form.enquiry textarea{min-block-size:8rem;resize:vertical}
form.enquiry .consent{display:flex;gap:.6rem;align-items:flex-start;font-weight:400}
form.enquiry .consent input{margin-block-start:.3rem}
.hp{position:absolute!important;inset-inline-start:-10000px;inline-size:1px;block-size:1px;overflow:hidden}
.form-status{min-block-size:1.5rem;font-weight:600}
.notice{font-size:.9rem;padding:.6rem .8rem;border-radius:var(--radius);background:#EFF6FF;color:#1E3A8A}
.map-card{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:1rem;padding:1.5rem;border:1px solid var(--c-border);border-radius:var(--radius)}
.social ul{display:flex;flex-wrap:wrap;gap:.75rem;list-style:none;padding:0;margin:1rem 0 0}
.social a{display:inline-flex;align-items:center;gap:.5rem;padding:.55rem 1rem;border:1px solid var(--c-border);border-radius:var(--btn-radius);text-decoration:none;color:var(--c-text)}
.social svg{inline-size:1.1rem;block-size:1.1rem}
.cta-band{background:var(--c-secondary);color:var(--c-on-secondary);border-radius:var(--radius);padding:3rem;display:flex;flex-wrap:wrap;gap:1.5rem;align-items:center;justify-content:space-between}
.cta-band p{margin:0;opacity:.92}.cta-band h2{margin:0 0 .3em}
.cta-band .btn{background:var(--c-on-secondary);color:var(--c-secondary);border-color:var(--c-on-secondary)}
.posts{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:1.5rem;margin-block-start:2rem}
.post-card a{color:var(--c-text);text-decoration:none}.post-card a:hover h3{text-decoration:underline}
.post-card time{color:var(--c-muted);font-size:.9rem}
.posts.list{grid-template-columns:1fr}
article.post{padding-block:4rem}
article.post .meta{color:var(--c-muted)}
article.post figure{margin:2rem 0}
article.post blockquote{border-inline-start:4px solid var(--c-accent);padding-inline-start:1rem;font-style:italic}
footer.site{border-block-start:1px solid var(--c-border);padding-block:3rem;color:var(--c-muted);font-size:.95rem}
footer.site .cols{display:flex;flex-wrap:wrap;gap:2rem;justify-content:space-between}
footer.site a{color:inherit}
.fallback-note{background:#FEF3C7;color:#78350F;padding:.5rem 1rem;text-align:center;font-size:.9rem}
.placeholder{outline:2px dashed #F59E0B;outline-offset:2px}
[data-sf-edit] [data-sf-field]{cursor:pointer}
[data-sf-edit] [data-sf-field]:hover{outline:2px solid #6366F1;outline-offset:3px}
[data-sf-edit] [data-sf-section].sf-selected{outline:3px solid #6366F1;outline-offset:-3px}
.visually-hidden{position:absolute!important;inline-size:1px;block-size:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
`;

/** Per-family personality on top of the base. Families change composition, not only colour. */
export const FAMILY_CSS: Record<TemplateFamily, string> = {
  editorial: String.raw`
body{font-size:1.125rem}
h1,h2{font-weight:600;letter-spacing:-.02em}
section.s+section.s:not(.alt){border-block-start:1px solid var(--c-border)}
.hero h1{font-size:clamp(2.4rem,7vw,calc(var(--fs-1) * 1.15))}
.card{border:none;border-block-start:3px solid var(--c-text);border-radius:0;padding-inline:0;background:transparent}
section.alt .card{background:transparent}
.eyebrow{font-style:italic;text-transform:none;letter-spacing:0;font-size:1rem}`,
  "modern-business": String.raw`
.card{box-shadow:0 1px 2px rgb(0 0 0 / .05),0 8px 24px rgb(0 0 0 / .06);border-color:transparent}
.hero{background:linear-gradient(180deg,var(--c-surface),var(--c-bg))}
h1,h2{font-weight:700}`,
  "bold-service": String.raw`
h1,h2{font-weight:800;text-transform:uppercase;letter-spacing:-.01em}
.hero{background:var(--c-secondary);color:var(--c-on-secondary)}
.hero .lead,.hero .eyebrow{color:inherit;opacity:.9}
.hero .btn.secondary{color:var(--c-on-secondary);border-color:currentColor}
.card{border-width:2px;border-color:var(--c-text)}
.icon{border-radius:0}
.btn{text-transform:uppercase;letter-spacing:.06em}`,
  "premium-portfolio": String.raw`
body{letter-spacing:.005em}
h1,h2,h3{font-weight:400;letter-spacing:.01em}
.hero{padding-block:calc(var(--section-pad) * 1.6)}
.eyebrow{letter-spacing:.3em}
.card{background:transparent;border-color:var(--c-border)}
.gallery{gap:.5rem}.gallery img{border-radius:0;aspect-ratio:3/4}
nav.primary a{text-transform:uppercase;letter-spacing:.18em;font-size:.82rem}`,
  "product-showcase": String.raw`
.hero{background:radial-gradient(1200px 500px at 70% -10%,color-mix(in srgb,var(--c-accent) 28%,transparent),transparent),var(--c-bg)}
.card{background:var(--c-surface);border:none}
section.alt .card{background:var(--c-bg)}
.icon{border-radius:50%;background:var(--c-accent);color:#111}
h1{font-weight:800}`,
  minimal: String.raw`
h1,h2{font-weight:500;letter-spacing:-.03em}
.card{border:none;padding:0;background:transparent}
section.alt .card{background:transparent}
.icon{background:transparent;color:var(--c-link);border:1px solid var(--c-border)}
header.site{border-block-end-color:transparent}
.btn{border-width:1px}`,
};

export function headerCss(theme: Theme): string {
  if (theme.headerStyle === "centered") return `header.site .bar{flex-wrap:wrap;justify-content:center}header.site .brand{margin-inline:auto;inline-size:100%;justify-content:center;padding-block-start:.75rem}@media (max-width:820px){header.site .brand{inline-size:auto;margin-inline:0 auto;justify-content:flex-start;padding:0}}`;
  if (theme.headerStyle === "transparent") return `header.site{background:transparent;backdrop-filter:none;position:relative;border:none}`;
  return "";
}

export function buttonCss(theme: Theme): string {
  return theme.buttonStyle === "outline" ? `.btn:not(.secondary){background:transparent;color:var(--c-link);border-color:var(--c-link)}` : "";
}

export const EDIT_CSS = `[data-sf-hidden]{opacity:.45}`;
