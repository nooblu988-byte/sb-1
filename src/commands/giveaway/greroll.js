const gw = require("../../utils/giveaway");

module.exports = gw.command("greroll", "Draw new winners", async (client, message, args) => {
    const g = gw.find(message, args[0]);
    if (g?.status !== "ended") return message.reply(gw.panel(`${client.emoji.cross} Give the message ID of an ended giveaway (within 14 days).`));
    try {
        const pool = (await gw.entrants(client, g)).filter((id) => !g.winners.includes(id));
        const winners = await gw.draw(client, g, pool);
        if (!winners.length) return message.reply(gw.panel(`${client.emoji.cross} Nobody else to pick.`));
        g.winners = winners;
        gw.save(client, g);
        await gw.announce(client, g, true);
        await gw.edit(client, g);
    } catch (err) {
        return message.reply(gw.panel(`${client.emoji.cross} Reroll failed: ${err.message}`));
    }
});
