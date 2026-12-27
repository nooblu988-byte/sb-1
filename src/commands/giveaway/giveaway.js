const {
    ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, ButtonBuilder, ButtonStyle, MessageFlags,
} = require("discord.js");

const list = (...items) => items.map((i) => `\`${i}\``).join(", ");

module.exports = {
    name: "giveaway",
    description: "Giveaway commands",
    category: "giveaway",
    cooldown: 3,
    run: async (client, message) => {
        const text = (t) => new TextDisplayBuilder().setContent(t);
        const box = new ContainerBuilder()
            .setAccentColor(0x26272f)
            .addTextDisplayComponents(text("## 🎁 GIVEAWAY COMMANDS"))
            .addSeparatorComponents(new SeparatorBuilder())
            .addTextDisplayComponents(
                text(`**__Giveaways__**\n${list("gstart <time> <winners> <prize>", "gend <message_id>", "gpause <message_id>", "gresume <message_id>", "greroll <message_id>", "giveaway")}`),
                text(`**__Giveaway Manager__**\n${list("gmanager <@role>", "gmanager reset")}`),
                text(`**__Giveaway Image Setup__**\n${list("gstartimage <imagelink | reset>", "gendimage <imagelink | reset>", "gimage <imagelink | reset>")}`),
                text(`**__Giveaway Emojis__**\n${list("gemoji <party | gift | dot | react | congrats> <emoji | reset>", "gemoji reset")}`)
            )
            .addSeparatorComponents(new SeparatorBuilder());

        const links = [["Invite Me", client.config.inviteURL], ["Support", client.config.support_server_link]]
            .filter(([, url]) => url?.startsWith("http"))
            .map(([label, url]) => new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(label).setURL(url));
        if (links.length) box.addActionRowComponents((row) => row.addComponents(...links));

        return message.reply({ components: [box], flags: MessageFlags.IsComponentsV2 });
    },
};
