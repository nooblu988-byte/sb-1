const {
    ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, SeparatorSpacingSize,
    ButtonBuilder, ButtonStyle, ChannelSelectMenuBuilder, StringSelectMenuBuilder, ChannelType, MessageFlags, PermissionFlagsBits,
} = require("discord.js");
const greet = require("../../utils/greetStore");
const gw = require("../../utils/giveaway");

// Emoji next to the "Greet Settings" title.
const TITLE_EMOJI = "1467109435435388980";
let titleEmoji;

const text = (t) => new TextDisplayBuilder().setContent(t);
const sep = () => new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small);
const payload = (box) => ({ components: [box], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [], repliedUser: false } });
const card = (content) => payload(new ContainerBuilder().setAccentColor(0x26272f).addTextDisplayComponents(text(content)));

// Accepts a normal emoji, a custom/Nitro emoji, or just a custom emoji ID.
const readEmoji = async (client, value) => {
    let custom = value.match(/^<(a?):(\w+):(\d{17,20})>$/);
    if (!custom && /^\d{17,20}$/.test(value)) {
        const gif = await fetch(`https://cdn.discordapp.com/emojis/${value}.gif`);
        custom = [null, gif.ok ? "a" : "", "greet", value];
    }
    if (!custom) {
        return /^(\p{Extended_Pictographic}|\p{Regional_Indicator})[\p{Emoji_Component}\p{Extended_Pictographic}\u200d\ufe0f]*$/u.test(value) ? value : null;
    }
    const [, a, name, id] = custom;
    return gw.usable(client, `<${a}:${name}:${id}>`, !!a, name, id);
};

module.exports = {
    name: "greet",
    description: "Greet new members in chat when they join",
    category: "welcome",
    cooldown: 3,

    run: async (client, message, args, prefix) => {
        const { guild, author } = message;
        const allowed =
            author.id === guild.ownerId ||
            client.config?.owner?.includes(author.id) ||
            client.lmdbGet(`ownerPermit1_${guild.id}`) === author.id ||
            client.lmdbGet(`ownerPermit2_${guild.id}`) === author.id ||
            message.member?.permissions.has(PermissionFlagsBits.Administrator);
        if (!allowed) return message.reply(card(`${client.emoji.cross} You need **Administrator** to use this command.`));

        const opt = args[0]?.toLowerCase();

        if (opt === "emoji") {
            const value = args[1];
            if (!value) return message.reply(card(`${client.emoji.cross} Usage: \`${prefix}greet emoji <emoji | reset>\``));
            let emoji;
            try {
                emoji = value === "reset" ? greet.DEFAULT_EMOJI : await readEmoji(client, value);
            } catch (err) {
                return message.reply(card(`${client.emoji.cross} Could not add that emoji: ${err.message}`));
            }
            if (!emoji) return message.reply(card(`${client.emoji.cross} That is not an emoji.`));
            greet.save(client, guild.id, { emoji });
            return message.reply(card(`${client.emoji.tick} Greet emoji set to ${emoji}`));
        }

        if (opt === "message") {
            // Taken from the raw message so that line breaks are kept.
            let template = message.content.replace(/^[\s\S]*?\bmessage\b[ \t]*/i, "").trim();
            if (!template) {
                return message.reply(card(
                    `**Usage:** \`${prefix}greet message <your text>\` or \`${prefix}greet message reset\`\n` +
                    "**You can use:** `{user}` `{username}` `{server}` `{count}` `{emoji}`\n" +
                    `**Example:** \`${prefix}greet message Hey {user}, welcome to {server}! {emoji}\``
                ));
            }
            if (template.length > 1500) return message.reply(card(`${client.emoji.cross} Keep the message under 1500 characters.`));
            const reset = template.toLowerCase() === "reset";
            template = reset ? greet.DEFAULT_MESSAGE : await gw.importEmojis(client, template);
            greet.save(client, guild.id, reset ? { message: template } : { message: template, custom: template });
            return message.reply(card(`${client.emoji.tick} ${reset ? "Default message selected" : "Greet message saved"}. Use \`${prefix}greet\` to preview it.`));
        }

        if (!titleEmoji) titleEmoji = await readEmoji(client, TITLE_EMOJI).catch(() => null);

        const live = () => greet.get(client, guild.id).channels.filter((id) => guild.channels.cache.has(id));

        const view = (open = true, note = "") => {
            const { emoji } = greet.get(client, guild.id);
            const channels = live();
            const box = new ContainerBuilder().setAccentColor(0x26272f)
                .addTextDisplayComponents(text(`## ${titleEmoji || "👋"} Greet Settings`))
                .addSeparatorComponents(sep())
                .addTextDisplayComponents(text(
                    `${client.emoji.arrow} **Status:** ${channels.length ? "Enabled" : "Disabled"}\n` +
                    `${client.emoji.arrow} **Channels:** ${channels.map((id) => `<#${id}>`).join(", ") || "None"}\n` +
                    `${client.emoji.arrow} **Emoji:** ${emoji}`
                ))
                .addSeparatorComponents(sep())
                .addTextDisplayComponents(text(
                    `**Preview**\n${greet.build(client, guild, author).content.slice(0, 900)}`
                ))
                .addSeparatorComponents(sep())
                .addTextDisplayComponents(text(
                    note || `-# Custom message: \`${prefix}greet message <text | reset>\`\n-# Emoji: \`${prefix}greet emoji <emoji | reset>\` (Nitro emojis work)`
                ));
            if (!open) return payload(box);

            const menu = new ChannelSelectMenuBuilder()
                .setCustomId("greet_channels")
                .setPlaceholder("Select greet channels (max 5)")
                .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildVoice)
                .setMinValues(0)
                .setMaxValues(5);
            if (channels.length) menu.setDefaultChannels(channels.slice(0, 5));

            const { message: active, custom } = greet.get(client, guild.id);
            const isDefault = active === greet.DEFAULT_MESSAGE;
            const styles = new StringSelectMenuBuilder()
                .setCustomId("greet_style")
                .setPlaceholder("Select greet message")
                .addOptions({ label: "Default Message", value: "default", description: "WELCOME TO server @user you are count emoji", default: isDefault });
            if (custom) {
                styles.addOptions({ label: "My Custom Message", value: "custom", description: custom.replace(/\s+/g, " ").slice(0, 90), default: !isDefault });
            }

            box.addActionRowComponents((row) => row.addComponents(styles))
                .addActionRowComponents((row) => row.addComponents(menu))
                .addActionRowComponents((row) => row.addComponents(
                    new ButtonBuilder().setCustomId("greet_test").setLabel("Test").setStyle(ButtonStyle.Success).setDisabled(!channels.length),
                    new ButtonBuilder().setCustomId("greet_reset").setLabel("Reset Emoji").setStyle(ButtonStyle.Secondary),
                    new ButtonBuilder().setCustomId("greet_off").setLabel("Disable").setStyle(ButtonStyle.Danger).setDisabled(!channels.length),
                ));
            return payload(box);
        };

        const sent = await message.reply(view());
        const col = sent.createMessageComponentCollector({ time: 300_000 });
        col.on("collect", async (i) => {
            try {
                if (i.user.id !== author.id) {
                    return await i.reply({ content: "This menu is not for you.", flags: MessageFlags.Ephemeral });
                }
                let note = "";
                if (i.customId === "greet_channels") greet.save(client, guild.id, { channels: i.values });
                if (i.customId === "greet_style") {
                    const { custom } = greet.get(client, guild.id);
                    greet.save(client, guild.id, { message: i.values[0] === "custom" && custom ? custom : greet.DEFAULT_MESSAGE });
                }
                if (i.customId === "greet_off") greet.save(client, guild.id, { channels: [] });
                if (i.customId === "greet_reset") greet.save(client, guild.id, { emoji: greet.DEFAULT_EMOJI });
                if (i.customId === "greet_test") {
                    await i.deferUpdate();
                    const failed = [];
                    for (const id of live()) {
                        await guild.channels.cache.get(id)
                            .send(greet.build(client, guild, author))
                            .catch(() => failed.push(`<#${id}>`));
                    }
                    note = failed.length
                        ? `${client.emoji.cross} I cannot send messages in ${failed.join(", ")}. Check my permissions.`
                        : `${client.emoji.tick} Test greet sent.`;
                    return await i.editReply(view(true, note));
                }
                await i.update(view());
            } catch (err) {
                console.error("[Greet] panel:", err.message);
            }
        });
        col.on("end", () => sent.edit(view(false)).catch(() => {}));
    },
};
