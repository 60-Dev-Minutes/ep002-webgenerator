/** Transactional email. Content is platform-authored only (no user-controlled HTML). */
export interface MailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export interface Mailer {
  readonly name: "cloudflare_email" | "log";
  send(m: MailMessage): Promise<{ ok: true; id?: string } | { ok: false; reason: string }>;
}

/** Minimal shape of the Workers `send_email` binding (Email Service). */
export interface SendEmailBinding {
  send(m: { to: string; from: { email: string; name: string }; subject: string; html: string; text: string }): Promise<unknown>;
}

export class CloudflareEmailMailer implements Mailer {
  readonly name = "cloudflare_email" as const;
  constructor(private readonly binding: SendEmailBinding, private readonly from: { email: string; name: string }, private readonly allowlist: string[] | null) {}
  async send(m: MailMessage) {
    // In staging/demo, only deliver to operator-approved addresses (no unsolicited email).
    if (this.allowlist && !this.allowlist.includes(m.to.toLowerCase())) return { ok: false as const, reason: "recipient_not_allowlisted" };
    try {
      const r = (await this.binding.send({ to: m.to, from: this.from, subject: m.subject, html: m.html, text: m.text })) as { messageId?: string } | undefined;
      return { ok: true as const, id: r?.messageId };
    } catch (e) {
      return { ok: false as const, reason: e instanceof Error ? e.message.slice(0, 200) : "send_failed" };
    }
  }
}

/** Local development only: keeps messages in memory so tests and the dev UI can read magic links. */
export class LogMailer implements Mailer {
  readonly name = "log" as const;
  readonly outbox: MailMessage[] = [];
  async send(m: MailMessage) {
    this.outbox.push(m);
    return { ok: true as const, id: `log-${this.outbox.length}` };
  }
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function magicLinkEmail(url: string, appName = "SiteForge"): Omit<MailMessage, "to"> {
  return {
    subject: `Your ${appName} sign-in link`,
    text: `Use this link to sign in to ${appName}. It expires in 15 minutes and works once.\n\n${url}\n\nIf you didn't request it, you can ignore this email.`,
    html: `<p>Use this link to sign in to ${appName}. It expires in 15 minutes and works once.</p><p><a href="${esc(url)}">Sign in to ${appName}</a></p><p style="color:#666;font-size:13px">If you didn't request it, you can ignore this email.</p>`,
  };
}
