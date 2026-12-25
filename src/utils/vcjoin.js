const {
    ContainerBuilder,
    TextDisplayBuilder,
    MessageFlags,
    PermissionFlagsBits,
} = require("discord.js");
const { key, join } = require("../../utils/vcStay");

const box = (text) => ({
    components: [new ContainerBuilder().addTextDisplayComponents(new TextDisplayBuilder().setContent(text))],
    flags: MessageFlags.IsComponentsV2,
});

module.exports = {
    name: "vcjoin",
    description: "Keep the bot permanently in this voice channel",
    category: "util",
    cooldown: 3,

    run: async (client, message) => {
        const { guild, author, channel } = message;

        const allowed =
            author.id === guild.ownerId ||
            client.config.owner?.includes(author.id) ||
            client.lmdbGet(`ownerPermit1_${guild.id}`) === author.id ||
            client.lmdbGet(`ownerPermit2_${guild.id}`) === author.id ||
            message.member?.permissions.has(PermissionFlagsBits.Administrator);

        if (!allowed) {
            return message.reply(box(`${client.emoji.cross} Only **admins, the server owner, extra owners or bot owners** can use this command.`));
        }

        if (!channel.isVoiceBased()) {
            return message.reply(box(`${client.emoji.cross} Run this command in the chat of the voice channel I should join.`));
        }

        const perms = channel.permissionsFor(guild.members.me);
        if (!perms?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect])) {
            return message.reply(box(`${client.emoji.cross} I need **View Channel** and **Connect** permission in this voice channel.`));
        }

        client.lmdbSet(key(guild.id), channel.id);
        join(guild, channel.id);

        return message.reply(box(`${client.emoji.tick} I will stay in ${channel} until I am disconnected.`));
    },
};
