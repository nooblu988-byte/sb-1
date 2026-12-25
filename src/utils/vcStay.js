const key = (guildId) => `vcstay_${guildId}`;

// Gateway-only join: the bot sits in the VC, no audio connection and no new dependency.
const join = (guild, channelId) =>
    guild.shard.send({
        op: 4,
        d: { guild_id: guild.id, channel_id: channelId, self_mute: false, self_deaf: true },
    });

module.exports = { key, join };
