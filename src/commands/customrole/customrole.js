const {
    ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, ButtonBuilder, ButtonStyle, MessageFlags,
} = require("discord.js");
const store = require("../../utils/customRoleStore");

const text = (t) => new TextDisplayBuilder().setContent(t);
const sep = () => new SeparatorBuilder();
const payload = (box) => ({ components: [box], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [], repliedUser: false } });
const card = (content) => payload(new ContainerBuilder().setAccentColor(0x26272f).addTextDisplayComponents(text(content)));
const list = (...items) => items.map((i) => `\`${i}\``).join(", ");

const findRole = (guild, value) => {
    const id = value.match(/^(?:<@&)?(\d{17,20})>?$/)?.[1];
    return id ? guild.roles.cache.get(id) : guild.roles.cache.find((r) => r.name.toLowerCase() === value.toLowerCase());
};

module.exports = {
    name: "customrole",
    description: "Give roles with your own short commands",
    category: "customrole",
    cooldown: 3,

    run: async (client, message, args, prefix) => {
        const { guild, author } = message;
        const opt = args[0]?.toLowerCase();

        if (!opt) {
            const box = new ContainerBuilder().setAccentColor(0x26272f)
                .addTextDisplayComponents(text("## 👥 CUSTOMROLE COMMANDS"))
                .addSeparatorComponents(sep())
                .addTextDisplayComponents(
                    text(`**__Custom Roles__**\n${list("customrole add <name> <role>", "customrole remove <name>", "customrole list")}`),
                    text(`**__Configuration__**\n${list("customrole reqrole <role>", "customrole reqrole reset", "customrole config", "customrole logschannel <channel>", "customrole logschannel reset")}`),
                    text(`**__Reset Settings__**\n${list("customrole reset")}`),
                    text(`-# After adding: \`${prefix}<name> @user\` gives the role, using it again removes it.`)
                )
                .addSeparatorComponents(sep());
            const links = [["Invite Me", client.config.inviteURL], ["Support", client.config.support_server_link]]
                .filter(([, url]) => url?.startsWith("http"))
                .map(([label, url]) => new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(label).setURL(url));
            if (links.length) box.addActionRowComponents((row) => row.addComponents(...links)).addSeparatorComponents(sep());
            box.addTextDisplayComponents(text("-# Developed By | Nooblu.Exe"));
            return message.reply(payload(box));
        }

        const fail = (why) => message.reply(card(`${client.emoji.cross} ${why}`));
        const done = (what) => message.reply(card(`${client.emoji.tick} ${what}`));
        if (!store.isOwner(client, guild, author.id)) return fail("Only the **server owner** or **extra owners** can manage custom roles.");

        const cfg = store.get(client, guild.id);

        if (opt === "add") {
            const name = args[1]?.toLowerCase();
            const value = args.slice(2).join(" ");
            if (!name || !value) return fail(`Usage: \`${prefix}customrole add <name> <role>\``);
            if (!/^[a-z0-9_-]{2,20}$/.test(name)) return fail("The name must be 2-20 letters, numbers, `-` or `_`, with no spaces.");
            if (client.commands.get(name) || client.commands.find((c) => c.aliases?.includes(name))) return fail(`\`${name}\` is already a bot command. Pick another name.`);
            if (!Object.hasOwn(cfg.roles, name) && Object.keys(cfg.roles).length >= 20) return fail("You can have at most 20 custom roles.");
            const role = findRole(guild, value);
            const why = store.problem(guild, role);
            if (why) return fail(why);
            store.save(client, guild.id, { roles: { ...cfg.roles, [name]: role.id } });
            return done(`\`${prefix}${name} @user\` now gives <@&${role.id}>.`);
        }

        if (opt === "remove") {
            const name = args[1]?.toLowerCase();
            if (!name || !Object.hasOwn(cfg.roles, name)) return fail("There is no custom role with that name.");
            const roles = { ...cfg.roles };
            delete roles[name];
            store.save(client, guild.id, { roles });
            return done(`Removed \`${name}\`.`);
        }

        if (opt === "list" || opt === "config") {
            const lines = Object.entries(cfg.roles).map(([n, id]) => `\`${prefix}${n}\` → <@&${id}>`).join("\n") || "No custom roles yet.";
            const head = opt === "config"
                ? `**Required role:** ${cfg.reqrole ? `<@&${cfg.reqrole}>` : "Not set (owners only)"}\n` +
                  `**Logs channel:** ${cfg.logs ? `<#${cfg.logs}>` : "Not set"}\n\n`
                : "";
            return message.reply(card(`## 👥 Custom Role ${opt === "config" ? "Config" : "List"}\n${head}${lines}`));
        }

        if (opt === "reqrole") {
            const value = args.slice(1).join(" ");
            if (value.toLowerCase() === "reset") {
                store.save(client, guild.id, { reqrole: null });
                return done("Required role removed. Only owners can use custom roles now.");
            }
            const role = value && findRole(guild, value);
            if (!role || role.id === guild.id) return fail(`Usage: \`${prefix}customrole reqrole <role>\``);
            store.save(client, guild.id, { reqrole: role.id });
            return done(`Members with <@&${role.id}> can now use custom roles.`);
        }

        if (opt === "logschannel") {
            if (args[1]?.toLowerCase() === "reset") {
                store.save(client, guild.id, { logs: null });
                return done("Logs channel removed.");
            }
            const channel = guild.channels.cache.get(args[1]?.match(/^(?:<#)?(\d{17,20})>?$/)?.[1]);
            if (!channel?.isTextBased()) return fail(`Usage: \`${prefix}customrole logschannel <channel>\``);
            store.save(client, guild.id, { logs: channel.id });
            return done(`Logs will be sent to <#${channel.id}>.`);
        }

        if (opt === "reset") {
            store.reset(client, guild.id);
            return done("All custom role settings have been reset.");
        }

        return fail(`Unknown option. Type \`${prefix}customrole\` to see the commands.`);
    },
};
