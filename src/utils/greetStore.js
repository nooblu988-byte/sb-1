const { escapeMarkdown } = require("discord.js");

const DEFAULT_EMOJI = "🎉";
const cache = new Map(); // guildId -> { channels: [], emoji }

// Key is "joingreet_": "greet_" is already used by the older welcome code.
const get = (client, guildId) => {
    if (!cache.has(guildId)) {
        const saved = client.lmdbGet(`joingreet_${guildId}`);
        cache.set(guildId, { channels: saved?.channels || [], emoji: saved?.emoji || DEFAULT_EMOJI });
    }
    return cache.get(guildId);
};

const save = (client, guildId, changes) => {
    const next = { ...get(client, guildId), ...changes };
    cache.set(guildId, next);
    client.lmdbSet(`joingreet_${guildId}`, next);
    return next;
};

const build = (guild, userId, emoji) => ({
    content: `**WELCOME TO ${escapeMarkdown(guild.name)}** <@${userId}> you are ${guild.memberCount} ${emoji}`,
    allowedMentions: { users: [userId] }, // only the new member is ever pinged
});

module.exports = { DEFAULT_EMOJI, get, save, build };
