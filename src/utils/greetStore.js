const { escapeMarkdown } = require("discord.js");

const DEFAULT_EMOJI = "🎉";
const DEFAULT_MESSAGE = "**WELCOME TO {server}** {user} you are {count} {emoji}";
const cache = new Map(); // guildId -> { channels: [], emoji, message, custom }

// Key is "joingreet_": "greet_" is already used by the older welcome code.
const get = (client, guildId) => {
    if (!cache.has(guildId)) {
        const saved = client.lmdbGet(`joingreet_${guildId}`);
        cache.set(guildId, {
            channels: saved?.channels || [],
            emoji: saved?.emoji || DEFAULT_EMOJI,
            message: saved?.message || DEFAULT_MESSAGE,
            // Your own message stays saved while the default one is selected.
            custom: saved?.custom || (saved?.message && saved.message !== DEFAULT_MESSAGE ? saved.message : null),
        });
    }
    return cache.get(guildId);
};

const save = (client, guildId, changes) => {
    const next = { ...get(client, guildId), ...changes };
    cache.set(guildId, next);
    client.lmdbSet(`joingreet_${guildId}`, next);
    return next;
};

const build = (client, guild, user) => {
    const { emoji, message } = get(client, guild.id);
    const values = {
        user: `<@${user.id}>`,
        username: escapeMarkdown(user.username || "member"),
        server: escapeMarkdown(guild.name),
        count: String(guild.memberCount),
        emoji,
    };
    return {
        content: message.replace(/\{(user|username|server|count|emoji)\}/gi, (_, k) => values[k.toLowerCase()]).slice(0, 2000),
        allowedMentions: { users: [user.id] }, // only the new member is ever pinged
    };
};

module.exports = { DEFAULT_EMOJI, DEFAULT_MESSAGE, get, save, build };
