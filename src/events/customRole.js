const { ContainerBuilder, TextDisplayBuilder, MessageFlags, PermissionFlagsBits } = require("discord.js");
const store = require("../utils/customRoleStore");

const card = (text) => ({
    components: [new ContainerBuilder().setAccentColor(0x26272f).addTextDisplayComponents(new TextDisplayBuilder().setContent(text))],
    flags: MessageFlags.IsComponentsV2,
    allowedMentions: { parse: [], repliedUser: false },
});

module.exports = (client) => {
    const cooldown = new Map();

    client.on("messageCreate", async (message) => {
        try {
            const { guild, author } = message;
            if (!guild || author.bot || !message.content) return;
            const { roles, reqrole, logs } = store.get(client, guild.id);
            if (!Object.keys(roles).length) return;

            // Same prefix rules as normal commands, including no-prefix users.
            const prefix = client.lmdbGet(`prefix_${guild.id}`) || client.config.prefix;
            const noPrefix = (client.lmdbGet("noprefix") || []).some((e) => e.userId === author.id);
            let content = message.content.trim();
            if (content.startsWith(prefix)) content = content.slice(prefix.length).trim();
            else if (!noPrefix) return;

            const [first = "", target = ""] = content.split(/\s+/);
            const name = first.toLowerCase();
            if (!Object.hasOwn(roles, name)) return;
            // A real command with the same name always wins.
            if (client.commands.get(name) || client.commands.find((c) => c.aliases?.includes(name))) return;
            if ((client.lmdbGet(`blacklist_${client.user.id}`) || []).includes(author.id)) return;

            const allowed = store.isOwner(client, guild, author.id) || (reqrole && message.member?.roles.cache.has(reqrole));
            if (!allowed) return;

            const reply = (text) => message.reply(card(text)).catch(() => {});
            const id = target.match(/^(?:<@!?)?(\d{17,20})>?$/)?.[1];
            if (!id) return reply(`${client.emoji.cross} Usage: \`${prefix}${name} <@user>\``);

            const key = `${guild.id}:${author.id}`;
            if (Date.now() - (cooldown.get(key) || 0) < 3_000) return reply(`${client.emoji.cross} Please wait a few seconds.`);
            cooldown.set(key, Date.now());

            // Checked on every use: the role may have gained permissions since it was added.
            const role = guild.roles.cache.get(roles[name]);
            const why = store.problem(guild, role);
            if (why) return reply(`${client.emoji.cross} ${why}`);

            const member = await guild.members.fetch(id).catch(() => null);
            if (!member) return reply(`${client.emoji.cross} That user is not in this server.`);

            const had = member.roles.cache.has(role.id);
            await member.roles[had ? "remove" : "add"](role, `Custom role "${name}" used by ${author.tag} (${author.id})`);
            await reply(`${client.emoji.tick} ${had ? "Removed" : "Added"} <@&${role.id}> ${had ? "from" : "to"} <@${member.id}>.`);

            const channel = logs && guild.channels.cache.get(logs);
            if (channel?.permissionsFor(guild.members.me)?.has(PermissionFlagsBits.SendMessages)) {
                await channel.send(card(
                    `**Custom Role ${had ? "Removed" : "Added"}**\n` +
                    `**Command:** \`${name}\`\n**Role:** <@&${role.id}>\n**Member:** <@${member.id}>\n**By:** <@${author.id}>\n` +
                    `**Time:** <t:${Math.floor(Date.now() / 1000)}:f>`
                ));
            }
        } catch (err) {
            console.error("[CustomRole]", err.message);
        }
    });
};
