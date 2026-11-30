/**
 * The "small email module" (SPEC 7): anything that can send one message.
 * Today: Gmail/any SMTP via nodemailer. To switch provider later, add another transport.
 */
import nodemailer from "nodemailer";

export type EmailAttachment = { filename: string; content: Uint8Array };
export type OutgoingEmail = {
  to: string[];
  cc: string[];
  subject: string;
  text: string;
  attachments?: EmailAttachment[];
  /** Threading (one conversation per ticket). */
  messageId?: string;
  inReplyTo?: string;
  references?: string;
};
export type SendResult = { messageId: string };

export interface EmailTransport {
  send(msg: OutgoingEmail): Promise<SendResult>;
}

export type SmtpConfig = {
  host: string;
  port: number;
  user: string;
  password: string;
  from: string;
};

/** Reads SMTP_* from the environment; returns null if not configured. */
export function smtpConfigFromEnv(env: NodeJS.ProcessEnv = process.env): SmtpConfig | null {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, EMAIL_FROM } = env;
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASSWORD) return null;
  return {
    host: SMTP_HOST,
    port: Number(SMTP_PORT || 465),
    user: SMTP_USER,
    password: SMTP_PASSWORD,
    from: EMAIL_FROM || SMTP_USER,
  };
}

export function createSmtpTransport(cfg: SmtpConfig): EmailTransport {
  const t = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.port === 465,
    auth: { user: cfg.user, pass: cfg.password },
  });
  return {
    async send(msg) {
      const info = await t.sendMail({
        from: cfg.from,
        to: msg.to.join(", "),
        cc: msg.cc.length ? msg.cc.join(", ") : undefined,
        subject: msg.subject,
        text: msg.text,
        messageId: msg.messageId,
        inReplyTo: msg.inReplyTo,
        references: msg.references,
        attachments: (msg.attachments ?? []).map((a) => ({ filename: a.filename, content: Buffer.from(a.content) })),
      });
      return { messageId: String(info.messageId ?? "") };
    },
  };
}
