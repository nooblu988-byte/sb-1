const {
    ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, SeparatorSpacingSize,
    ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, MessageFlags,
} = require("discord.js");
const wl = require("../../utils/whitelist");

const text = (t) => new TextDisplayBuilder().setContent(t);
const sep = () => new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small);
const payload = (box) => ({ components: [box], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [], repliedUser: false } });
const card = (content, color = 0x26272f) => payload(new ContainerBuilder().setAccentColor(color).addTextDisplayComponents(text(content)));

module.exports = {
    name: "whitelist",
    aliases: ["wl"],
    description: "Antinuke and automod whitelist with separate permissions",
    category: "antinuke",
    cooldown: 3,

    run: async (client, message, args, prefix) => {
        const gid = message.guild.id;
        const allowed =
            message.author.id === message.guild.ownerId ||
            client.config?.owner?.includes(message.author.id) ||
            client.lmdbGet(`ownerPermit1_${gid}`) === message.author.id ||
            client.lmdbGet(`ownerPermit2_${gid}`) === message.author.id;
        if (!allowed) return message.reply(card(`${client.emoji.cross} Only the **server owner** can use this command.`, 0xff0000));

        const opt = args[0]?.toLowerCase();

        if (!opt) {
            return message.reply(card(
                `## ${client.emoji.shield} Whitelist Manager\n` +
                `\`${prefix}whitelist add <@user...>\` — Choose permissions\n` +
                `\`${prefix}whitelist remove <@user...>\` — Remove completely\n` +
                `\`${prefix}whitelist show\` — View all whitelisted users\n` +
                `\`${prefix}whitelist reset\` — Clear the whitelist\n\n` +
                "-# Antinuke and Automod permissions are selected separately. Works for bots too."
            ));
        }

        if (opt === "show") {
            const entries = [...wl.load(client, gid)];
            if (!entries.length) return message.reply(card(`## ${client.emoji.shield} Whitelisted Users\n\nNo users are currently whitelisted.`));
            let page = 0;
            const pages = Math.ceil(entries.length / 10);
            const view = (buttons = true) => {
                const lines = entries.slice(page * 10, page * 10 + 10).map(([id, perms], i) => {
                    const am = [...perms].filter((p) => p.startsWith("am_")).length;
                    return `\`${page * 10 + i + 1}.\` <@${id}> — Antinuke \`${perms.size - am}/${wl.ANTINUKE.length}\` • Automod \`${am}/${wl.AUTOMOD.length}\``;
                });
                const box = new ContainerBuilder().setAccentColor(0x26272f)
                    .addTextDisplayComponents(text(`## ${client.emoji.shield} Whitelisted Users — ${entries.length}`))
                    .addSeparatorComponents(sep())
                    .addTextDisplayComponents(text(lines.join("\n")))
                    .addSeparatorComponents(sep())
                    .addTextDisplayComponents(text(`-# Page ${page + 1}/${pages}`));
                if (buttons && pages > 1) {
                    box.addActionRowComponents((row) => row.addComponents(
                        new ButtonBuilder().setCustomId("prev").setLabel("Previous").setStyle(ButtonStyle.Secondary).setDisabled(page === 0),
                        new ButtonBuilder().setCustomId("next").setLabel("Next").setStyle(ButtonStyle.Secondary).setDisabled(page === pages - 1),
                    ));
                }
                return payload(box);
            };
            const sent = await message.reply(view());
            const col = sent.createMessageComponentCollector({ filter: (i) => i.user.id === message.author.id, time: 300_000 });
            col.on("collect", (i) => {
                page += i.customId === "next" ? 1 : -1;
                i.update(view()).catch(() => {});
            });
            col.on("end", () => sent.edit(view(false)).catch(() => {}));
            return;
        }

        if (opt === "reset") {
            const sent = await message.reply(payload(new ContainerBuilder().setAccentColor(0xff0000)
                .addTextDisplayComponents(text(`## ⚠️ Confirm Reset\nThis removes **${wl.load(client, gid).size}** users from the whitelist.`))
                .addActionRowComponents((row) => row.addComponents(
                    new ButtonBuilder().setCustomId("yes").setLabel("Confirm Reset").setStyle(ButtonStyle.Danger),
                    new ButtonBuilder().setCustomId("no").setLabel("Cancel").setStyle(ButtonStyle.Secondary),
                ))));
            const col = sent.createMessageComponentCollector({ filter: (i) => i.user.id === message.author.id, time: 30_000, max: 1 });
            col.on("collect", (i) => {
                if (i.customId === "yes") wl.reset(client, gid);
                i.update(card(i.customId === "yes" ? `${client.emoji.disabled2} Whitelist has been reset.` : "Reset cancelled.")).catch(() => {});
            });
            col.on("end", (got) => { if (!got.size) sent.edit(card("Reset timed out.")).catch(() => {}); });
            return;
        }

        const removing = opt === "remove";
        const raw = removing || opt === "add" ? args.slice(1) : args;
        const ids = [...new Set(raw.map((a) => a.match(/^(?:<@!?)?(\d{17,20})>?$/)?.[1]).filter(Boolean))].slice(0, 10);
        const users = (await Promise.all(ids.map((id) => client.users.fetch(id).catch(() => null)))).filter(Boolean);
        if (!users.length) return message.reply(card(`${client.emoji.cross} Please provide a user mention or ID.`));
        const targets = users.map((u) => `<@${u.id}>`).join(", ");

        if (removing) {
            for (const u of users) wl.set(client, gid, u.id, []);
            return message.reply(card(`${client.emoji.disabled2} Removed from the whitelist: ${targets}`, 0xff0000));
        }

        // Permissions that every selected target already has
        const current = () => new Set(wl.get(client, gid, users[0].id).filter((p) => users.every((u) => wl.has(client, gid, u.id, p))));

        const view = (open = true) => {
            const have = current();
            const lines = (list) => list.map(([k, label]) => `${have.has(k) ? client.emoji.wl_on : client.emoji.wl_off} » ${label}`).join("\n");
            const box = new ContainerBuilder().setAccentColor(0x26272f)
                .addTextDisplayComponents(text(`## ${client.emoji.shield} Whitelisted User Details`))
                .addSeparatorComponents(sep())
                .addTextDisplayComponents(text(`**Antinuke Permissions:**\n${lines(wl.ANTINUKE)}`))
                .addSeparatorComponents(sep())
                .addTextDisplayComponents(text(`**Automod Permissions:**\n${lines(wl.AUTOMOD)}`))
                .addSeparatorComponents(sep())
                .addTextDisplayComponents(text(`**Target:** ${targets}`));
            if (!open) return payload(box);

            const menu = (id, placeholder, list) => new StringSelectMenuBuilder()
                .setCustomId(id).setPlaceholder(placeholder).setMinValues(0).setMaxValues(list.length)
                .addOptions(list.map(([value, label]) => ({ value, label, default: have.has(value) })));
            box.addActionRowComponents((row) => row.addComponents(menu("antinuke", "Select Antinuke permissions", wl.ANTINUKE)))
                .addActionRowComponents((row) => row.addComponents(menu("automod", "Select Automod permissions", wl.AUTOMOD)))
                .addActionRowComponents((row) => row.addComponents(
                    new ButtonBuilder().setCustomId("all").setLabel("Whitelist All").setStyle(ButtonStyle.Success),
                    new ButtonBuilder().setCustomId("none").setLabel("Remove All").setStyle(ButtonStyle.Danger),
                    new ButtonBuilder().setCustomId("done").setLabel("Done").setStyle(ButtonStyle.Secondary),
                ));
            return payload(box);
        };

        const sent = await message.reply(view());
        const col = sent.createMessageComponentCollector({ time: 300_000 });
        col.on("collect", (i) => {
            if (i.user.id !== message.author.id) {
                return i.reply({ content: "This menu is not for you.", flags: MessageFlags.Ephemeral }).catch(() => {});
            }
            if (i.customId === "done") {
                i.update(view(false)).catch(() => {});
                return col.stop("done");
            }
            for (const u of users) {
                let next;
                if (i.customId === "all") next = [...wl.keys(wl.ANTINUKE), ...wl.keys(wl.AUTOMOD)];
                else if (i.customId === "none") next = [];
                else {
                    // Replace only the category whose menu was used
                    const isAm = i.customId === "automod";
                    next = [...wl.get(client, gid, u.id).filter((p) => p.startsWith("am_") !== isAm), ...i.values];
                }
                wl.set(client, gid, u.id, next);
            }
            i.update(view()).catch(() => {});
        });
        col.on("end", (_, reason) => { if (reason !== "done") sent.edit(view(false)).catch(() => {}); });
    },
};
