// Messages staff write in /admin and the bot posts or edits.

const SNOWFLAKE_RE = /^\d{17,20}$/;
const LINK_RE = /^https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/channels\/(\d{17,20})\/(\d{17,20})\/(\d{17,20})\/?$/;
// Discord's limits: 2000 characters of content, 256 for an embed title, 4096 for its description.
const MAX_CONTENT = 2000;
const MAX_TITLE = 256;
const MAX_DESCRIPTION = 4096;
const EMBED_COLOR = 0xffd21f;
const PINGS = ['none', 'everyone', 'participant'];

const fail = (error) => ({ ok: false, status: 400, error });

function readText({ embed, title, text }) {
  const cleanTitle = typeof title === 'string' ? title.trim() : '';
  const cleanText = typeof text === 'string' ? text.trim() : '';
  if (embed) {
    if (!cleanTitle && !cleanText) return fail('An embed needs a title or a message.');
    if (cleanTitle.length > MAX_TITLE) return fail(`Title must be ${MAX_TITLE} characters or fewer.`);
    if (cleanText.length > MAX_DESCRIPTION) return fail(`Message must be ${MAX_DESCRIPTION} characters or fewer.`);
  } else {
    if (!cleanText) return fail('Message is empty.');
    if (cleanText.length > MAX_CONTENT) return fail(`Message must be ${MAX_CONTENT} characters or fewer.`);
  }
  return { ok: true, title: cleanTitle, text: cleanText };
}

// Returns the Discord payload for a new message, or why the request is invalid.
export function buildNewMessage(body, { participantRoleId }) {
  if (!body || typeof body !== 'object') return fail('Body must be a JSON object');
  if (!SNOWFLAKE_RE.test(String(body.channelId ?? ''))) return fail('Pick a channel.');
  const ping = body.ping ?? 'none';
  if (!PINGS.includes(ping)) return fail('Unknown ping option.');
  const embed = body.embed === true;
  const text = readText({ embed, title: body.title, text: body.text });
  if (!text.ok) return text;

  const pingText = { none: '', everyone: '@everyone', participant: `<@&${participantRoleId}>` }[ping];
  const allowed_mentions = {
    none: { parse: [] },
    everyone: { parse: ['everyone'] },
    participant: { parse: [], roles: [participantRoleId] },
  }[ping];
  // Mentions inside an embed never notify anyone, so the ping always goes in the content.
  const payload = embed
    ? {
        ...(pingText && { content: pingText }),
        embeds: [{ color: EMBED_COLOR, ...(text.title && { title: text.title }), ...(text.text && { description: text.text }) }],
        allowed_mentions,
      }
    : { content: pingText ? `${pingText}\n\n${text.text}` : text.text, allowed_mentions };
  if ((payload.content ?? '').length > MAX_CONTENT) return fail(`Message must be ${MAX_CONTENT} characters or fewer.`);
  return { ok: true, channelId: String(body.channelId), payload };
}

export function parseMessageLink(link, guildId) {
  const match = LINK_RE.exec(String(link ?? '').trim());
  if (!match || match[1] !== guildId) return fail('Paste a message link from this server (right-click the message → Copy Message Link).');
  return { ok: true, channelId: match[2], messageId: match[3] };
}

// What the editor shows: the first embed's title and description, or the plain content.
export function editableParts(message) {
  const embed = message.embeds?.[0];
  return embed
    ? { embed: true, title: embed.title ?? '', text: embed.description ?? '' }
    : { embed: false, title: '', text: message.content ?? '' };
}

// Rebuilds the message with new text. Everything else on it (colour, fields, images, other
// embeds, pings already sent) is kept; Discord rejects the read-only parts it sends back.
export function buildEdit(message, body) {
  const { embed } = editableParts(message);
  const text = readText({ embed, title: body?.title, text: body?.text });
  if (!text.ok) return text;
  if (!embed) return { ok: true, payload: { content: text.text, allowed_mentions: { parse: [] } } };

  const keep = ({ title, url, description, color, fields, author, footer, image, thumbnail }) => ({
    title, url, description, color, fields, author, footer,
    image: image && { url: image.url },
    thumbnail: thumbnail && { url: thumbnail.url },
  });
  const [first, ...rest] = message.embeds.map(keep);
  const edited = { ...first, title: text.title || undefined, description: text.text || undefined };
  return { ok: true, payload: { embeds: [edited, ...rest], allowed_mentions: { parse: [] } } };
}
