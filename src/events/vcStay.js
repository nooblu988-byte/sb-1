const { key, join } = require("../utils/vcStay");

module.exports = (client) => {
    // Puts the bot back if it is not in its saved VC (restart, reconnect, missed event).
    const restore = (guild) => {
        const channelId = client.lmdbGet(key(guild.id));
        if (!channelId) return;
        if (!guild.channels.cache.has(channelId)) return client.lmdbDel(key(guild.id));
        if (guild.members.me?.voice.channelId !== channelId) join(guild, channelId);
    };
    const restoreAll = () => client.guilds.cache.forEach(restore);

    client.once("clientReady", () => {
        setTimeout(restoreAll, 5_000);
        setInterval(restoreAll, 60_000);
    });

    client.on("voiceStateUpdate", (oldState, newState) => {
        if (newState.id !== client.user.id) return;
        const { guild } = newState;
        const channelId = client.lmdbGet(key(guild.id));
        if (!channelId) return;

        // Disconnected by someone: stop staying. Ignored right after startup,
        // when a leftover event from the old session could wipe the setting.
        if (!newState.channelId) {
            if (oldState.channelId && client.uptime > 30_000) client.lmdbDel(key(guild.id));
            return;
        }

        // Dragged to another VC: go back.
        if (newState.channelId !== channelId) join(guild, channelId);
    });
};
