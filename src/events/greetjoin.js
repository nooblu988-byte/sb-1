const greet = require("../utils/greetStore");

// During a join raid, stop after this many greets so the bot is not rate limited.
const LIMIT = 15;
const WINDOW = 10_000;

module.exports = (client) => {
    const recent = new Map(); // guildId -> join times

    client.on("guildMemberAdd", (member) => {
        if (member.user.bot) return;
        const { guild } = member;
        const { channels, emoji } = greet.get(client, guild.id);
        if (!channels.length) return;

        const now = Date.now();
        const times = (recent.get(guild.id) || []).filter((t) => now - t < WINDOW);
        if (times.length >= LIMIT) return;
        recent.set(guild.id, [...times, now]);

        for (const id of channels) {
            guild.channels.cache.get(id)?.send(greet.build(guild, member.id, emoji))
                .catch((err) => console.error(`[Greet] ${guild.id}/${id}: ${err.message}`));
        }
    });
};
