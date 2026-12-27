const crypto = require("crypto");
const {
    ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, MediaGalleryBuilder,
    MediaGalleryItemBuilder, MessageFlags, PermissionFlagsBits, Routes,
} = require("discord.js");
const ICONS = require("./giveawayIcons");
const FILE = require("../giveawayEmojis.json"); // your own emojis, for all servers

const active = new Map(); // messageId -> giveaway (authoritative while the bot runs)
const busy = new Set();
const defaults = { party: "🎉", gift: "🎁", dot: "•", react: "🎉", congrats: "🎉" };
const CUSTOM = /<(a?):(\w{2,32}):(\d{17,20})>/g;

const save = (client, g) => {
    active.set(g.messageId, g);
    client.lmdbSet(`giveaway_${g.messageId}`, g);
};
const forget = (client, g) => {
    active.delete(g.messageId);
    client.lmdbDel(`giveaway_${g.messageId}`);
};
const load = (client) => {
    for (const key of client.lmdb.getKeys({ start: "giveaway_", end: "giveaway_~" })) {
        const g = client.lmdbGet(key);
        if (g?.messageId) active.set(g.messageId, g);
    }
};

// ─── Emojis ─────────────────────────────────────────────
let appEmojis;
const listAppEmojis = async (client) => {
    if (!appEmojis) {
        const res = await client.rest.get(Routes.applicationEmojis(client.application.id));
        appEmojis = res.items ?? res;
    }
    return appEmojis;
};
const upload = async (client, name, image) => {
    const list = await listAppEmojis(client);
    let e = list.find((x) => x.name === name);
    if (!e) {
        e = await client.rest.post(Routes.applicationEmojis(client.application.id), { body: { name, image } });
        list.push(e);
    }
    return `<${e.animated ? "a" : ""}:${e.name}:${e.id}>`;
};

// Copies a Nitro / other-server emoji to the bot, so the bot can always show and react with it.
const usable = async (client, full, animated, name, id) => {
    if (client.emojis.cache.has(id)) return full;
    const own = (await listAppEmojis(client)).find((e) => e.id === id);
    if (own) return full;
    const ext = animated ? "gif" : "png";
    const res = await fetch(`https://cdn.discordapp.com/emojis/${id}.${ext}?size=128`);
    if (!res.ok) throw new Error("emoji download failed");
    const data = Buffer.from(await res.arrayBuffer()).toString("base64");
    return upload(client, `gwx_${id}`, `data:image/${ext};base64,${data}`);
};
const importEmojis = async (client, text) => {
    let out = text;
    for (const [full, a, name, id] of text.matchAll(CUSTOM)) {
        out = out.replace(full, await usable(client, full, !!a, name, id).catch(() => `:${name}:`));
    }
    return out;
};

// An emoji from giveawayEmojis.json; null when empty or unusable.
const fromFile = async (client, value) => {
    if (!value) return null;
    // Only an ID: work out the rest (Discord serves .gif only for animated emojis).
    if (/^\d{17,20}$/.test(value)) {
        const known = client.emojis.cache.get(value);
        if (known) return known.toString();
        const gif = await fetch(`https://cdn.discordapp.com/emojis/${value}.gif`).catch(() => null);
        value = `<${gif?.ok ? "a" : ""}:gw:${value}>`;
    }
    const custom = value.match(/^<(a?):(\w+):(\d+)>$/);
    if (!custom) return value;
    return usable(client, value, !!custom[1], custom[2], custom[3]).catch((e) => {
        console.error(`[Giveaway] emoji ${value}: ${e.message}`);
        return null;
    });
};

const emojisFor = async (client, guildId) => {
    const set = client.lmdbGet(`gwemoji_${guildId}`) || {};
    const out = {};
    for (const slot of Object.keys(defaults)) {
        out[slot] = set[slot]
            || await fromFile(client, FILE[slot])
            || (ICONS[slot] && await upload(client, `gw_${slot}`, `data:image/png;base64,${ICONS[slot]}`).catch(() => null))
            || defaults[slot];
    }
    return out;
};
const reactionPath = (emoji) => encodeURIComponent(emoji.replace(/^<a?:|>$/g, ""));

// ─── UI ─────────────────────────────────────────────────
const text = (t) => new TextDisplayBuilder().setContent(t);
const panel = (content, color = 0x26272f) => ({
    components: [new ContainerBuilder().setAccentColor(color).addTextDisplayComponents(text(content))],
    flags: MessageFlags.IsComponentsV2,
    allowedMentions: { parse: [], repliedUser: false },
});

const render = (client, g) => {
    const e = g.emojis;
    const ended = g.status === "ended";
    const title = ended ? "Giveaway Ended" : g.status === "paused" ? "Giveaway Paused" : "Giveaway";
    const winners = g.winners?.length ? g.winners.map((id) => `<@${id}>`).join(", ") : "No valid entries";
    const lines = ended
        ? [`**Winner(s):** ${winners}`, `**Total Participants:** ${g.participants}`]
        : [
            g.status === "paused" ? "**Ends:** Paused" : `**Ends:** <t:${Math.floor(g.endsAt / 1000)}:R>`,
            `**Winners:** ${g.count}`,
            `**React with** ${e.react} **to enter**`,
        ];
    lines.push(`**Hosted by** <@${g.hostId}>`);

    const box = new ContainerBuilder()
        .setAccentColor(0xfff3b0)
        .addTextDisplayComponents(text(`## ${e.gift} ${g.prize} ${e.gift}`))
        .addTextDisplayComponents(text(lines.map((l) => `${e.dot} ${l}`).join("\n")));

    const images = client.lmdbGet(`gwimage_${g.guildId}`) || {};
    const image = ended ? images.end || images.start : images.start;
    if (image) box.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(image)));

    const stamp = ended ? g.endedAt : g.endsAt;
    box.addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(text(`-# ${ended ? "Ended at" : "Ends at"} • <t:${Math.floor(stamp / 1000)}:f>`));

    return {
        components: [text(`### ${e.party} ${title} ${e.party}`), box],
        flags: MessageFlags.IsComponentsV2,
        allowedMentions: { parse: [] },
    };
};

const edit = (client, g) =>
    client.rest.patch(Routes.channelMessage(g.channelId, g.messageId), {
        body: {
            components: render(client, g).components.map((c) => c.toJSON()),
            flags: MessageFlags.IsComponentsV2,
            allowed_mentions: { parse: [] },
        },
    });

// ─── Winners ────────────────────────────────────────────
const entrants = async (client, g) => {
    const ids = [];
    let after = "0";
    for (;;) {
        const page = await client.rest.get(
            Routes.channelMessageReaction(g.channelId, g.messageId, reactionPath(g.emojis.react)),
            { query: new URLSearchParams({ limit: "100", after }) }
        );
        ids.push(...page.filter((u) => !u.bot).map((u) => u.id));
        if (page.length < 100) return ids;
        after = page[page.length - 1].id;
    }
};

// Cryptographic random draw; people who left the server are skipped.
const draw = async (client, g, pool) => {
    const left = [...pool];
    const winners = [];
    while (winners.length < g.count && left.length) {
        const [id] = left.splice(crypto.randomInt(left.length), 1);
        try {
            await client.rest.get(Routes.guildMember(g.guildId, id));
            winners.push(id);
        } catch (err) {
            if (err.code !== 10007 && err.code !== 10013) throw err; // real error: retry later
        }
    }
    return winners;
};

const announce = async (client, g, reroll) => {
    const emoji = (await emojisFor(client, g.guildId)).congrats;
    const link = `https://discord.com/channels/${g.guildId}/${g.channelId}/${g.messageId}`;
    const content = g.winners.length
        ? `${emoji} **Congrats** ${g.winners.map((id) => `<@${id}>`).join(", ")}! You won **${g.prize}**, hosted by <@${g.hostId}>${reroll ? " (reroll)" : ""}`
        : `No valid entries for **${g.prize}**, so there is no winner.`;
    return client.rest.post(Routes.channelMessages(g.channelId), {
        body: {
            content,
            components: [{ type: 1, components: [{ type: 2, style: 5, label: "Jump to Giveaway", url: link }] }],
            allowed_mentions: { users: g.winners },
            message_reference: { message_id: g.messageId, fail_if_not_exists: false },
        },
    });
};

// Safe to call again: winners are saved before announcing, so a failed step is retried, never redrawn.
const finish = async (client, g) => {
    if (busy.has(g.messageId)) return;
    busy.add(g.messageId);
    try {
        if (g.status !== "ended") {
            const pool = await entrants(client, g);
            const winners = await draw(client, g, pool);
            Object.assign(g, { status: "ended", endedAt: Date.now(), participants: pool.length, winners, announced: false });
            save(client, g);
        }
        if (!g.announced) {
            await announce(client, g);
            g.announced = true;
            save(client, g);
            await edit(client, g).catch((e) => console.error("[Giveaway] edit:", e.message));
        }
    } catch (err) {
        console.error(`[Giveaway] ${g.messageId}: ${err.message}`);
        if (err.code === 10003 || err.code === 10008) forget(client, g); // channel or message deleted
        else g.retryAt = Date.now() + 30_000;
    } finally {
        busy.delete(g.messageId);
    }
};

// ─── Command helpers ────────────────────────────────────
const canManage = (client, message) => {
    const role = client.lmdbGet(`gwmanager_${message.guild.id}`);
    return message.author.id === message.guild.ownerId
        || message.member.permissions.has(PermissionFlagsBits.ManageGuild)
        || (role && message.member.roles.cache.has(role));
};

const command = (name, description, run) => ({
    name,
    description,
    category: "giveaway",
    cooldown: 3,
    run: async (client, message, args) => {
        if (!canManage(client, message)) {
            return message.reply(panel(`${client.emoji.cross} You need **Manage Server** or the giveaway manager role.`));
        }
        return run(client, message, args);
    },
});

const find = (message, id) => {
    const g = active.get(id);
    return g?.guildId === message.guild.id ? g : null;
};

const isImage = async (url) => {
    if (!/^https:\/\/\S+$/.test(url)) return false;
    const res = await fetch(url, { signal: AbortSignal.timeout(8_000) }).catch(() => null);
    res?.body?.cancel().catch(() => {});
    return !!res?.ok && res.headers.get("content-type")?.startsWith("image/");
};

const imageCommand = (name, slots) =>
    command(name, `Set the giveaway ${slots.join(" and ")} banner`, async (client, message, args) => {
        const value = args[0]?.replace(/^<|>$/g, "") || message.attachments.first()?.url;
        if (!value) {
            return message.reply(panel(`${client.emoji.cross} Usage: \`${name} <image link | reset>\` or attach an image.`));
        }
        if (value !== "reset" && !(await isImage(value))) {
            return message.reply(panel(`${client.emoji.cross} That is not a direct image link. Attach the image with the command, or use a link that opens only the image.`));
        }
        const images = { ...client.lmdbGet(`gwimage_${message.guild.id}`) };
        for (const slot of slots) {
            if (value === "reset") delete images[slot];
            else images[slot] = value;
        }
        client.lmdbSet(`gwimage_${message.guild.id}`, images);
        return message.reply(panel(`${client.emoji.tick} Giveaway image ${value === "reset" ? "removed" : "saved"}.`));
    });

module.exports = {
    active, save, forget, load, finish, edit, render, panel, command, find, imageCommand,
    entrants, draw, announce, emojisFor, importEmojis, usable, reactionPath, defaults,
};
