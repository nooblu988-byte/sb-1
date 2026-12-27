const gw = require("../../utils/giveaway");

module.exports = {
    name: "gmanager",
    description: "Set the giveaway manager role",
    category: "giveaway",
    cooldown: 3,
    run: async (client, message, args) => {
        if (!message.member.permissions.has("Administrator") && message.author.id !== message.guild.ownerId) {
            return message.reply(gw.panel(`${client.emoji.cross} Only admins can change the giveaway manager.`));
        }
        const key = `gwmanager_${message.guild.id}`;
        if (args[0] === "reset") {
            client.lmdbDel(key);
            return message.reply(gw.panel(`${client.emoji.tick} Giveaway manager role removed.`));
        }
        const role = message.mentions.roles.first() || message.guild.roles.cache.get(args[0]);
        if (!role || role.id === message.guild.id) return message.reply(gw.panel(`${client.emoji.cross} Usage: \`gmanager <@role>\` or \`gmanager reset\``));
        client.lmdbSet(key, role.id);
        return message.reply(gw.panel(`${client.emoji.tick} <@&${role.id}> can now manage giveaways.`));
    },
};
