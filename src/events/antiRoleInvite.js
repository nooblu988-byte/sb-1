const { PermissionFlagsBits: P, Routes } = require("discord.js");

// true = also ban people who join through a whitelisted user's / owner's link.
const BAN_JOINER_ON_TRUSTED_INVITE = false;

const DANGEROUS = [
    P.Administrator, P.BanMembers, P.KickMembers, P.ModerateMembers,
    P.ManageGuild, P.ManageChannels, P.ManageRoles, P.ManageWebhooks,
    P.ManageMessages, P.ManageThreads, P.ManageNicknames, P.MentionEveryone,
    P.ManageGuildExpressions, P.ManageEvents,
    P.MoveMembers, P.MuteMembers, P.DeafenMembers,
].reduce((a, b) => a | b, 0n);

const noop = () => {};

module.exports = (client) => {
    const cache = new Map(); // guildId -> Map(code -> { inviterId, roleIds, uses })
    const handled = new Set();

    const invitesOf = (gid) => {
        if (!cache.has(gid)) cache.set(gid, new Map());
        return cache.get(gid);
    };

    const entry = (raw) => ({
        inviterId: raw.inviter?.id ?? raw.inviter_id ?? null,
        roleIds: raw.role_ids ?? raw.roles?.map((r) => r.id) ?? [],
        uses: raw.uses ?? 0,
    });

    const isTrusted = (guild, userId) =>
        userId === client.user.id ||
        userId === guild.ownerId ||
        !!client.config.owner?.includes(userId) ||
        client.lmdbGet(`ownerPermit1_${guild.id}`) === userId ||
        client.lmdbGet(`ownerPermit2_${guild.id}`) === userId ||
        !!client._whitelistCache?.get(guild.id)?.has(userId);

    const fetchInvites = async (guild) => {
        const list = await client.rest.get(Routes.guildInvites(guild.id));
        return new Map(list.map((i) => [i.code, entry(i)]));
    };

    const sync = async (guild) => {
        const fresh = await fetchInvites(guild).catch(() => null);
        if (fresh) cache.set(guild.id, fresh);
    };

    const ban = (gid, uid, reason) =>
        client.rest
            .put(Routes.guildBan(gid, uid), { body: { delete_message_seconds: 0 }, reason })
            .catch((e) => console.warn(`[RoleInvite] Could not ban ${uid} in ${gid}: ${e.message}`));

    client.once("clientReady", () => client.guilds.cache.forEach(sync));
    client.on("guildCreate", sync);

    client.ws.on("INVITE_CREATE", (data) => {
        if (data.guild_id) invitesOf(data.guild_id).set(data.code, entry(data));
    });

    // Kept for a short while: a single-use invite is deleted the moment it is used.
    client.ws.on("INVITE_DELETE", (data) => {
        setTimeout(() => cache.get(data.guild_id)?.delete(data.code), 30_000);
    });

    const check = async (member) => {
        const { guild } = member;
        if (member.user.bot || !client._antinukeCache?.get(guild.id)) return;
        if (isTrusted(guild, member.id)) return;

        const dangerous = member.roles.cache.filter(
            (r) => r.id !== guild.id && !r.managed && (r.permissions.bitfield & DANGEROUS) !== 0n
        );
        if (!dangerous.size) return;

        const key = `${guild.id}:${member.id}`;
        if (handled.has(key)) return;
        handled.add(key);
        setTimeout(() => handled.delete(key), 15_000);

        const matching = (map) => [...map].filter(([, i]) => i.roleIds.some((id) => dangerous.has(id)));

        const known = invitesOf(guild.id);
        let found = matching(known);

        // Invite not seen yet (made while the bot was offline).
        if (!found.length) {
            const fresh = await fetchInvites(guild).catch(() => null);
            if (fresh) found = matching(fresh);
        }
        if (!found.length) return;

        let bad = found.filter(([, i]) => !isTrusted(guild, i.inviterId));

        // Trusted and untrusted links give the same role: see which one was used.
        if (bad.length && bad.length < found.length) {
            const fresh = await fetchInvites(guild).catch(() => null);
            if (!fresh) return;
            found = found.filter(([code, i]) => !fresh.has(code) || fresh.get(code).uses > i.uses);
            for (const [code, i] of fresh) if (known.has(code)) known.get(code).uses = i.uses;
            bad = found.filter(([, i]) => !isTrusted(guild, i.inviterId));
        }

        if (!bad.length) {
            if (BAN_JOINER_ON_TRUSTED_INVITE) ban(guild.id, member.id, "Antinuke: Joined with a dangerous role invite");
            return;
        }

        // Everything fires at once, nothing waits for anything else.
        ban(guild.id, member.id, "Antinuke: Joined with a dangerous role invite");
        for (const [code, i] of bad) {
            client.rest.delete(Routes.invite(code), { reason: "Antinuke: Dangerous role invite" }).catch(noop);
            known.delete(code);
        }
        for (const id of new Set(bad.map(([, i]) => i.inviterId).filter(Boolean))) {
            ban(guild.id, id, "Antinuke: Created a dangerous role invite");
        }
    };

    const run = (member) => check(member).catch((e) => console.error("[RoleInvite]", e.message));

    client.on("guildMemberAdd", run);
    // The invite's roles can arrive just after the join itself.
    client.on("guildMemberUpdate", (_old, member) => {
        if (Date.now() - member.joinedTimestamp < 15_000) run(member);
    });
};
