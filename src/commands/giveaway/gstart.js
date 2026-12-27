const gw = require("../../utils/giveaway");

const UNIT = { s: 1e3, m: 6e4, h: 36e5, d: 864e5, w: 6048e5 };

module.exports = gw.command("gstart", "Start a giveaway", async (client, message, args) => {
    const [time = "", count = "", ...rest] = args;
    const ms = /^(\d+[smhdw])+$/i.test(time)
        ? [...time.toLowerCase().matchAll(/(\d+)([smhdw])/g)].reduce((t, [, n, u]) => t + n * UNIT[u], 0)
        : 0;
    const winners = /^\d+w?$/i.test(count) ? parseInt(count, 10) : 0;
    const prize = rest.join(" ");

    if (ms < 10_000 || ms > 60 * 864e5 || winners < 1 || winners > 30 || !prize || prize.length > 200) {
        return message.reply(gw.panel(`${client.emoji.cross} Usage: \`gstart <time> <winners> <prize>\`\nExample: \`gstart 1h30m 2 Nitro\` (10s to 60d, 1-30 winners)`));
    }

    const g = {
        guildId: message.guild.id,
        channelId: message.channel.id,
        hostId: message.author.id,
        prize: await gw.importEmojis(client, prize),
        count: winners,
        endsAt: Date.now() + ms,
        status: "running",
        emojis: await gw.emojisFor(client, message.guild.id),
    };

    let sent;
    try {
        sent = await message.channel.send(gw.render(client, g));
        await sent.react(g.emojis.react);
    } catch (err) {
        await sent?.delete().catch(() => {});
        return message.reply(gw.panel(`${client.emoji.cross} Could not start: ${err.message}\nCheck my permissions (Send Messages, Add Reactions, Read History), the image link and the emojis.`)).catch(() => {});
    }

    g.messageId = sent.id;
    gw.save(client, g);
    await message.delete().catch(() => {});
});
