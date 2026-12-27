const gw = require("../../utils/giveaway");

module.exports = gw.command("gresume", "Resume a paused giveaway", async (client, message, args) => {
    const g = gw.find(message, args[0]);
    if (g?.status !== "paused") return message.reply(gw.panel(`${client.emoji.cross} Give the message ID of a paused giveaway.`));
    Object.assign(g, { status: "running", endsAt: Date.now() + g.remaining });
    gw.save(client, g);
    await gw.edit(client, g).catch(() => {});
    return message.reply(gw.panel(`${client.emoji.tick} Giveaway resumed.`));
});
