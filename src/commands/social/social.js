'use strict';

const { PermissionFlagsBits } = require('discord.js');
const { getSubs, saveSubs, seenKey, latestPosts, resolveSource, platformOf, send } = require('../../utils/socialNotify');

const MAX_PER_GUILD = 15;

module.exports = {
  name: 'social',
  aliases: ['socialmedia', 'ytnotify'],
  description: 'Announce new social media posts in your channels',
  category: 'social',
  cooldown: 5,
  run: async (client, message, args, prefix) => {
    const say = (content) => message.channel.send({ content, allowedMentions: { parse: [] } });
    const { guild, member } = message;

    if (member.id !== guild.ownerId && !member.permissions.has(PermissionFlagsBits.ManageGuild)) {
      return say('You need the **Manage Server** permission to use this command.');
    }

    const sub = args[0]?.toLowerCase();
    const all = getSubs(client);
    const mine = all.filter((s) => s.guildId === guild.id);

    if (sub === 'list') {
      return say(mine.length
        ? mine.map((s, i) => `**${i + 1}.** ${s.name} (${s.platform || 'Feed'}) → <#${s.channelId}>`).join('\n')
        : 'Nothing added yet.');
    }

    if (sub === 'remove' || sub === 'test') {
      const item = mine[Number(args[1] || 1) - 1];
      if (!item) return say(`Use \`${prefix}social list\` to get the number.`);
      if (sub === 'remove') {
        saveSubs(client, all.filter((s) => s.id !== item.id));
        return say(`Removed **${item.name}**.`);
      }
      try {
        const [video] = await latestPosts(item.source);
        if (!video) return say('There are no posts yet.');
        await send(client, { ...item, ping: null }, video);
        return say(`Test post sent to <#${item.channelId}>.`);
      } catch (err) {
        return say(`Test failed: ${err.message}`);
      }
    }

    const target = message.mentions.channels.first();
    if (sub !== 'add' || !args[1] || !target) {
      return say(`**Usage:**\n\`${prefix}social add <link> #channel [everyone | here] [@role1 @role2 ...]\`\n`
        + `-# YouTube / Reddit: channel or page link. Instagram, TikTok, X, etc: an RSS feed link.\n`
        + `\`${prefix}social list\`\n\`${prefix}social test <number>\`\n\`${prefix}social remove <number>\``);
    }
    if (target.guild.id !== guild.id) return say('Pick a channel from this server.');

    const pingArg = args.slice(2).join(' ');
    const ping = [
      ...(/\beveryone\b/i.test(pingArg) ? ['everyone'] : []),
      ...(/\bhere\b/i.test(pingArg) ? ['here'] : []),
      ...message.mentions.roles.keys(),
    ];
    if (ping.length && !member.permissions.has(PermissionFlagsBits.MentionEveryone)) {
      return say('You need the **Mention Everyone** permission to set a ping.');
    }

    const needed = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks];
    if (ping.length) needed.push(PermissionFlagsBits.MentionEveryone);
    if (!target.permissionsFor(guild.members.me)?.has(needed)) {
      return say(`I need View Channel, Send Messages, Embed Links${ping.length ? ' and Mention Everyone' : ''} in <#${target.id}>.`);
    }

    let found, posts;
    try {
      found = await resolveSource(args[1]);
      posts = await latestPosts(found.source);
    } catch (err) {
      return say(`Could not add that link: ${err.message}`);
    }
    if (!posts.length && !found.ytId) return say('That link is not an RSS feed with posts.');
    const platform = found.platform || platformOf(posts[0].url);
    const name = posts[0]?.author || platform;

    // Re-read after the awaits so a parallel command isn't overwritten.
    // The same link can go to several channels; re-adding updates that channel.
    const rest = getSubs(client).filter((s) =>
      !(s.guildId === guild.id && s.source === found.source && s.channelId === target.id));
    if (rest.filter((s) => s.guildId === guild.id).length >= MAX_PER_GUILD) {
      return say(`Limit is ${MAX_PER_GUILD} feeds per server.`);
    }
    const entry = {
      ...found, platform, name, ping, guildId: guild.id, channelId: target.id,
      id: `${guild.id}${Date.now()}`, addedAt: Date.now(),
    };
    posts.forEach((p) => client.lmdbSet(seenKey(entry, p.id), true)); // don't post old ones
    await saveSubs(client, [...rest, entry]);
    await client.lmdb.flushed;
    if (found.ytId) await client.subscribeYouTube?.(found.ytId);
    return say(`Added **${name}** (${platform}). New posts will be sent in <#${target.id}>.`);
  },
};
