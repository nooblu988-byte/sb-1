const gw = require("../../utils/giveaway");

module.exports = gw.command("gend", "End a giveaway now", async (client, message, args) => {
    const g = gw.find(message, args[0]);
    if (!g || g.status === "ended") return message.reply(gw.panel(`${client.emoji.cross} Give the message ID of a running giveaway.`));
    await gw.finish(client, g);
    return message.react("✅").catch(() => {});
});
