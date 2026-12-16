'use strict';

const crypto = require('crypto');
const { topicUrl, getSubs, parseFeed, latestPosts, announce } = require('../utils/socialNotify');

const PATH = '/youtube/websub';
const POLL_MS = 30_000;
const RENEW_MS = 24 * 60 * 60 * 1000;

module.exports = (client) => {
  // Render sets RENDER_EXTERNAL_URL itself; PUBLIC_URL is for other hosts.
  const baseUrl = process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL;
  const secret = () => crypto.createHmac('sha256', client.token).update('websub').digest('hex');

  client.subscribeYouTube = async (ytId) => {
    if (!baseUrl) return;
    await fetch('https://pubsubhubbub.appspot.com/subscribe', {
      method: 'POST',
      body: new URLSearchParams({
        'hub.mode': 'subscribe',
        'hub.topic': topicUrl(ytId),
        'hub.callback': `${baseUrl.replace(/\/$/, '')}${PATH}`,
        'hub.secret': secret(),
        'hub.lease_seconds': '432000',
      }),
      signal: AbortSignal.timeout(10_000),
    }).catch((err) => console.error('[Social] subscribe failed:', err.message));
  };

  // Called by the HTTP server in index.js. Returns true if it handled the request.
  client.socialWebhook = (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname !== PATH) return false;

    if (req.method === 'GET') { // hub verifying our subscription
      const topic = url.searchParams.get('hub.topic');
      const ok = url.searchParams.get('hub.mode') === 'subscribe'
        && getSubs(client).some((s) => s.ytId && topicUrl(s.ytId) === topic);
      res.statusCode = ok ? 200 : 404;
      res.end(ok ? url.searchParams.get('hub.challenge') : '');
      return true;
    }

    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 1_000_000) req.destroy();
      else chunks.push(chunk);
    });
    req.on('end', () => {
      res.end('ok');
      if (!client.token) return;
      const body = Buffer.concat(chunks);
      const expected = `sha1=${crypto.createHmac('sha1', secret()).update(body).digest('hex')}`;
      const given = String(req.headers['x-hub-signature'] || '');
      if (given.length !== expected.length
        || !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected))) return;
      for (const post of parseFeed(body.toString('utf8'))) {
        for (const sub of getSubs(client).filter((s) => s.ytId === post.ytId)) {
          announce(client, sub, post).catch(() => {});
        }
      }
    });
    return true;
  };

  client.once('clientReady', () => {
    if (client.cluster && client.cluster.id !== 0) return; // one poller only

    let polling = false;
    setInterval(async () => {
      if (polling) return;
      polling = true;
      const subs = getSubs(client);
      await Promise.all([...new Set(subs.map((s) => s.source))].map(async (source) => {
        try {
          const posts = (await latestPosts(source)).slice(0, 10).reverse(); // oldest first
          for (const sub of subs.filter((s) => s.source === source)) {
            for (const post of posts) await announce(client, sub, post);
          }
        } catch {} // feeds fail now and then; next round retries
      }));
      polling = false;
    }, POLL_MS);

    const renew = () => new Set(getSubs(client).map((s) => s.ytId).filter(Boolean))
      .forEach((id) => client.subscribeYouTube(id));
    renew();
    setInterval(renew, RENEW_MS);
  });
};
