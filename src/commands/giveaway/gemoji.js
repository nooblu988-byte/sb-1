const gw = require("../../utils/giveaway");

module.exports = gw.command("gemoji", "Change the giveaway emojis", async (client, message, args) => {
    const key = `gwemoji_${message.guild.id}`;
    const [slot, value] = args;
    if (slot === "reset") {
        client.lmdbDel(key);
        return message.reply(gw.panel(`${client.emoji.tick} All giveaway emojis are back to default.`));
    }
    if (!(slot in gw.defaults) || !value) {
        return message.reply(gw.panel(`${client.emoji.cross} Usage: \`gemoji <party | gift | dot | react | congrats> <emoji | reset>\` or \`gemoji reset\``));
    }
    const set = { ...client.lmdbGet(key) };
    if (value === "reset") delete set[slot];
    else {
        const custom = value.match(/^<(a?):(\w+):(\d+)>$/);
        if (!custom && !/^(\p{Extended_Pictographic}|\p{Regional_Indicator}|•)/u.test(value)) {
            return message.reply(gw.panel(`${client.emoji.cross} That is not an emoji.`));
        }
        try {
            set[slot] = custom ? await gw.usable(client, value, !!custom[1], custom[2], custom[3]) : value;
        } catch (err) {
            return message.reply(gw.panel(`${client.emoji.cross} Could not add that emoji: ${err.message}`));
        }
    }
    client.lmdbSet(key, set);
    return message.reply(gw.panel(`${client.emoji.tick} Saved. It applies to new giveaways.`));
});
