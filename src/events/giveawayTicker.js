const gw = require("../utils/giveaway");

module.exports = (client) => {
    client.once("clientReady", () => {
        gw.load(client); // running giveaways survive restarts
        setInterval(() => {
            const now = Date.now();
            for (const g of gw.active.values()) {
                if (!client.guilds.cache.has(g.guildId) || g.retryAt > now) continue;
                if ((g.status === "running" && g.endsAt <= now) || (g.status === "ended" && !g.announced)) {
                    gw.finish(client, g);
                } else if (g.status === "ended" && now - g.endedAt > 14 * 86_400_000) {
                    gw.forget(client, g); // reroll stays available for 14 days
                }
            }
        }, 3_000);
    });
};
