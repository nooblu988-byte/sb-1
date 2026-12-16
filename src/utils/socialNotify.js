'use strict';

const crypto = require('crypto');
const dns = require('dns').promises;
const net = require('net');
const { Routes } = require('discord.js');

const SUBS_KEY = 'social_subs';
const MAX_AGE_MS = 24 * 60 * 60 * 1000; // never announce posts older than this
const claimed = new Set();

const topicUrl = (ytId) => `https://www.youtube.com/xml/feeds/videos.xml?channel_id=${ytId}`;
const ytFeedUrl = (ytId) => `https://www.youtube.com/feeds/videos.xml?channel_id=${ytId}`;

const getSubs = (client) => client.lmdbGet(SUBS_KEY) || [];
const saveSubs = (client, subs) => client.lmdbSet(SUBS_KEY, subs);
const seenKey = (sub, postId) =>
  `social_seen_${sub.id}_${crypto.createHash('sha1').update(postId).digest('hex')}`;

// Users can supply feed links, so never let a request reach a private address.
const blocked = new net.BlockList();
[['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.168.0.0', 16]].forEach(([ip, bits]) => blocked.addSubnet(ip, bits));
[['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10]]
  .forEach(([ip, bits]) => blocked.addSubnet(ip, bits, 'ipv6'));

async function fetchText(link, hops = 0) {
  const url = new URL(link);
  if (url.protocol !== 'https:') throw new Error('Only https links are allowed');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = await dns.lookup(host, { all: true });
  if (addresses.some((a) => blocked.check(a.address, a.family === 6 ? 'ipv6' : 'ipv4'))) {
    throw new Error('Link not allowed');
  }
  const res = await fetch(url, {
    redirect: 'manual',
    headers: { 'user-agent': 'Mozilla/5.0 (DiscordNotifyBot)', 'accept-language': 'en', cookie: 'SOCS=CAI' },
    signal: AbortSignal.timeout(10_000),
  });
  const next = res.headers.get('location');
  if (res.status >= 300 && res.status < 400 && next && hops < 3) {
    return fetchText(new URL(next, url).href, hops + 1);
  }
  if (!res.ok) throw new Error(`Feed returned ${res.status}`);
  const chunks = [];
  let size = 0;
  for await (const chunk of res.body) {
    size += chunk.length;
    if (size > 3_000_000) throw new Error('Feed too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

const decode = (s = '') => s
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
  .replace(/&#39;/g, "'").replace(/&amp;/g, '&').trim();

// Handles both RSS (<item>) and Atom (<entry>, used by YouTube and Reddit).
function parseFeed(xml) {
  const head = xml.split(/<(?:item|entry)[\s>]/)[0];
  const feedTitle = decode(head.match(/<title[^>]*>([\s\S]*?)<\/title>/)?.[1]);
  return [...xml.matchAll(/<(item|entry)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/g)].map(([, , e]) => {
    const pick = (re) => e.match(re)?.[1];
    const text = (tag) => decode(pick(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`)));
    const url = decode(pick(/<link[^>]*rel="alternate"[^>]*href="([^"]+)"/)
      || pick(/<link>([\s\S]*?)<\/link>/) || pick(/<link[^>]*href="([^"]+)"/));
    const videoId = pick(/<yt:videoId>([\w-]+)</);
    const image = videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`
      : decode(pick(/<(?:media:thumbnail|media:content|enclosure)[^>]*url="([^"]+\.(?:jpe?g|png|webp|gif)[^"]*)"/i)
        || pick(/<media:thumbnail[^>]*url="([^"]+)"/)
        || decode(e).match(/<img[^>]*src="([^"]+)"/)?.[1]);
    return {
      id: videoId || text('guid') || text('id') || url,
      ytId: pick(/<yt:channelId>([\w-]+)</),
      url,
      image,
      title: text('title') || 'New post',
      author: text('name') || feedTitle,
      published: Date.parse(text('published') || text('pubDate') || text('dc:date') || text('updated')),
    };
  }).filter((p) => p.id && /^https?:\/\//.test(p.url));
}

const latestPosts = async (source) => parseFeed(await fetchText(source));

async function youtubeChannelId(url) {
  const direct = url.pathname.match(/^\/channel\/(UC[\w-]{22})/);
  if (direct) return direct[1];
  const html = await fetchText(`https://www.youtube.com${url.pathname}`);
  const found = html.match(/<link rel="canonical" href="https:\/\/www\.youtube\.com\/channel\/(UC[\w-]{22})"/)
    || html.match(/"externalId":"(UC[\w-]{22})"/);
  if (!found) throw new Error('YouTube channel not found');
  return found[1];
}

// Turns what the user typed into { platform, source, ytId? }.
async function resolveSource(input) {
  const text = input.replace(/^<|>$/g, '');
  if (/^UC[\w-]{22}$/.test(text)) return { platform: 'YouTube', ytId: text, source: ytFeedUrl(text) };
  const url = new URL(text.startsWith('@') ? `https://www.youtube.com/${text}`
    : text.startsWith('http') ? text : `https://${text}`);
  const host = url.hostname.replace(/^(www|m)\./, '');

  if (host === 'youtube.com' && !url.pathname.startsWith('/feeds/')) {
    const ytId = await youtubeChannelId(url);
    return { platform: 'YouTube', ytId, source: ytFeedUrl(ytId) };
  }
  if (host === 'reddit.com') {
    const path = url.pathname.replace(/\/(\.rss)?$/, '');
    return { platform: 'Reddit', source: `https://www.reddit.com${path.replace(/\.rss$/, '')}/new/.rss` };
  }
  if (['instagram.com', 'tiktok.com', 'x.com', 'twitter.com', 'facebook.com', 'threads.net'].includes(host)) {
    throw new Error('This site has no free public feed. Make an RSS feed link for the profile (for example with rss.app) and add that link instead');
  }
  return { platform: null, source: url.href };
}

const PLATFORMS = {
  'youtube.com': 'YouTube', 'youtu.be': 'YouTube', 'instagram.com': 'Instagram', 'tiktok.com': 'TikTok',
  'x.com': 'X', 'twitter.com': 'X', 'facebook.com': 'Facebook', 'threads.net': 'Threads', 'reddit.com': 'Reddit',
};
const platformOf = (link) => {
  const host = new URL(link).hostname.replace(/^(www|m)\./, '');
  return PLATFORMS[host] || host;
};
const COLORS = { YouTube: 0xff0000, Instagram: 0xe1306c, Reddit: 0xff4500, TikTok: 0x25f4ee, Facebook: 0x1877f2 };

function buildMessage(sub, post) {
  const platform = sub.platform || platformOf(post.url);
  const pings = [].concat(sub.ping || []); // 'everyone', 'here' and/or role IDs
  const kind = platform === 'YouTube' ? 'video' : 'post';
  return {
    content: pings.map((p) => (/^\d+$/.test(p) ? `<@&${p}>` : `@${p}`)).join(' '),
    allowed_mentions: {
      parse: pings.some((p) => p === 'everyone' || p === 'here') ? ['everyone'] : [],
      roles: pings.filter((p) => /^\d+$/.test(p)),
    },
    embeds: [{
      color: COLORS[platform] ?? 0x5865f2,
      title: `${post.author || sub.name} published a new ${kind} on ${platform}`.slice(0, 256),
      description: `**[${post.title.replace(/[[\]]/g, '').slice(0, 300)}](${post.url})**`,
      ...(/^https?:\/\//.test(post.image || '') && { image: { url: post.image } }),
      footer: { text: `${platform} • Published` },
      timestamp: new Date(post.published || Date.now()).toISOString(),
    }],
  };
}

// Uses REST so it works even if the guild lives on another shard.
const send = (client, sub, post) =>
  client.rest.post(Routes.channelMessages(sub.channelId), { body: buildMessage(sub, post) });

async function announce(client, sub, post) {
  if (post.published && !(Date.now() - post.published < MAX_AGE_MS && post.published >= sub.addedAt)) return;
  const key = seenKey(sub, post.id);
  if (claimed.has(key) || client.lmdbGet(key)) return;
  claimed.add(key); // claimed before sending, so push + poll can't double post
  try {
    await send(client, sub, post);
    client.lmdbSet(key, true);
  } catch (err) {
    claimed.delete(key); // retried on the next poll
    console.error('[Social] send failed:', err.message);
  }
}

module.exports = {
  topicUrl, getSubs, saveSubs, seenKey, parseFeed, latestPosts, resolveSource, platformOf, send, announce,
};
