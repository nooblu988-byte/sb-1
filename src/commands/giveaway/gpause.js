const gw = require("../../utils/giveaway");

module.exports = gw.command("gpause", "Pause a giveaway", async (client, message, args) => {
    const g = gw.find(message, args[0]);
    if (g?.status !== "running") return message.reply(gw.panel(`${client.emoji.cross} Give the message ID of a running giveaway.`));
    Object.assign(g, { status: "paused", remaining: Math.max(0, g.endsAt - Date.now()) });
    gw.save(client, g);
    await gw.edit(client, g).catch(() => {});
    return message.reply(gw.panel(`${client.emoji.tick} Giveaway paused.`));
});
