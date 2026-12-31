const { PermissionFlagsBits: P, Routes } = require("discord.js");
const { Pool } = require("undici");
const { addHeat, getConfig: getHeatConfig, getWhitelist: getHeatWhitelist } = require("../utils/heatSystem");

// true = also ban people who join through a whitelisted user's / owner's link.
const BAN_JOINER_ON_TRUSTED_INVITE = true;

const DANGEROUS = [
    P.Administrator, P.BanMembers, P.KickMembers, P.ModerateMembers,
    P.ManageGuild, P.ManageChannels, P.ManageRoles, P.ManageWebhooks,
    P.ManageMessages, P.ManageThreads, P.ManageNicknames, P.MentionEveryone,
    P.ManageGuildExpressions, P.ManageEvents,
    P.MoveMembers, P.MuteMembers, P.DeafenMembers,
].reduce((a, b) => a | b, 0n);

const noop = () => {};
const log = (text) => console.log(`[RoleInvite] ${text}`);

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
        require("../utils/whitelist").has(client, guild.id, userId, "invite");

    const fetchInvites = async (guild) => {
        const list = await client.rest.get(Routes.guildInvites(guild.id)).catch((e) => {
            log(`Cannot read invites in ${guild.id} (Manage Server needed?): ${e.message}`);
            throw e;
        });
        return new Map(list.map((i) => [i.code, entry(i)]));
    };

    const sync = async (guild) => {
        const fresh = await fetchInvites(guild).catch(() => null);
        if (fresh) cache.set(guild.id, fresh);
    };

    // Same direct HTTP/2 route the antinuke uses, so nothing waits in a queue.
    const pool = new Pool("https://discord.com", { allowH2: true, connections: 4, keepAliveTimeout: 20_000 });

    const send = async (method, route, reason, body) => {
        try {
            const res = await pool.request({
                method,
                path: `/api/v10${route}`,
                headers: {
                    authorization: `Bot ${client.token}`,
                    "x-audit-log-reason": encodeURIComponent(reason),
                    ...(body && { "content-type": "application/json" }),
                },
                body: body && JSON.stringify(body),
            });
            await res.body.dump();
            if (res.statusCode < 300 || res.statusCode === 404) return; // 404: already gone
            if (res.statusCode !== 429) return log(`${method} ${route} failed with status ${res.statusCode}`);
        } catch (e) {
            log(`${method} ${route} failed: ${e.message}`);
        }
        // Rate limited or network error: discord.js queues it and retries.
        await client.rest[method.toLowerCase()](route, { reason, body })
            .catch((e) => log(`${method} ${route} retry failed: ${e.message}`));
    };

    const ban = (gid, uid, reason) =>
        send("PUT", Routes.guildBan(gid, uid), reason, { delete_message_seconds: 0 });
    const removeInvite = (code, reason) => send("DELETE", Routes.invite(code), reason);

    // Discord can hand out an old link again without any event, so whitelist
    // changes are applied to the links that already exist. Memory only, no API calls.
    const sweep = () => {
        if (!client._whitelistCache) return;
        for (const [gid, invites] of cache) {
            const guild = client.guilds.cache.get(gid);
            if (!guild || !client._antinukeCache?.get(gid)) continue;
            const heatOn = !!getHeatConfig(client, gid)?.enabled;
            const heatSafe = getHeatWhitelist(client, gid);

            for (const [code, invite] of invites) {
                const { inviterId, roleIds } = invite;
                if (!inviterId || inviterId === client.user.id || invite.removed) continue;
                const dangerous = roleIds.some((id) => {
                    const role = guild.roles.cache.get(id);
                    return role && (role.permissions.bitfield & DANGEROUS) !== 0n;
                });
                if (!dangerous) continue;

                // Creator is not antinuke-whitelisted (any more): remove the link,
                // so the next one they make is new and gets the instant ban.
                if (!isTrusted(guild, inviterId)) {
                    invite.removed = true;
                    log(`Removing old invite ${code}: ${inviterId} is not whitelisted`);
                    removeInvite(code, "Antinuke: Dangerous role invite");
                } else if (heatOn && inviterId !== guild.ownerId) {
                    // Beast Mode: a link that never added heat (made while whitelisted,
                    // or loaded at startup) is removed, so the next one is new and counts.
                    if (heatSafe.includes(inviterId)) invite.counted = false;
                    else if (!invite.counted) {
                        invite.removed = true;
                        log(`Removing old invite ${code}: ${inviterId} is not Beast Mode whitelisted`);
                        removeInvite(code, "Beast Mode: Old dangerous role invite");
                    }
                }
            }
        }
    };

    client.once("clientReady", () => {
        client.guilds.cache.forEach(sync);
        setInterval(() => {
            try { sweep(); } catch (e) { console.error("[RoleInvite]", e.message); }
        }, 1_000);
    });
    client.on("guildCreate", sync);

    client.ws.on("INVITE_CREATE", (data) => {
        if (!data.guild_id) return;
        const invite = entry(data);
        invite.counted = !getHeatWhitelist(client, data.guild_id).includes(invite.inviterId);
        invitesOf(data.guild_id).set(data.code, invite);
        log(`Invite ${data.code} created by ${invite.inviterId}, roles: ${invite.roleIds.join(", ") || "none"}`);

        // Beast Mode heat for just making a dangerous role invite (joins add their own).
        const guild = client.guilds.cache.get(data.guild_id);
        if (!guild || !client._antinukeCache?.get(guild.id)) return;
        if (!invite.inviterId || invite.inviterId === client.user.id) return;
        const dangerous = invite.roleIds.some((id) => {
            const role = guild.roles.cache.get(id);
            return role && (role.permissions.bitfield & DANGEROUS) !== 0n;
        });
        if (!dangerous) return;

        // Not whitelisted: remove the link and ban the creator now, before anyone joins.
        // The cached entry stays for a moment, so a joiner who slips in is still banned.
        if (!isTrusted(guild, invite.inviterId)) {
            invite.removed = true;
            removeInvite(data.code, "Antinuke: Dangerous role invite");
            ban(guild.id, invite.inviterId, "Antinuke: Created a dangerous role invite");
        }
        addHeat(client, guild, "Beast Mode: Dangerous Role Invite", invite.inviterId).catch(noop);
    });

    // Kept for a short while: a single-use invite is deleted the moment it is used.
    client.ws.on("INVITE_DELETE", (data) => {
        setTimeout(() => cache.get(data.guild_id)?.delete(data.code), 30_000);
    });

    const check = async (member) => {
        const { guild } = member;
        if (member.user.bot) return;
        if (!client._antinukeCache?.get(guild.id)) return log(`Antinuke is off in ${guild.id}, ignoring ${member.id}`);
        if (isTrusted(guild, member.id)) return log(`${member.id} is trusted (owner / whitelist), ignoring`);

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
        if (!found.length) return log(`${member.id} has a dangerous role but no invite gives it`);

        let bad = found.filter(([, i]) => !isTrusted(guild, i.inviterId));

        // Several creators' links give the same role: see which one was used.
        const mixed = bad.length > 0 && bad.length < found.length;
        if (new Set(found.map(([, i]) => i.inviterId)).size > 1) {
            const fresh = await fetchInvites(guild).catch(() => null);
            const used = fresh
                ? found.filter(([code, i]) => !fresh.has(code) || fresh.get(code).uses > i.uses)
                : [];
            if (fresh) for (const [code, i] of fresh) if (known.has(code)) known.get(code).uses = i.uses;
            if (used.length) {
                found = used;
                bad = found.filter(([, i]) => !isTrusted(guild, i.inviterId));
            } else if (mixed) {
                return log(`Could not tell which invite ${member.id} used`);
            }
        }

        // Beast Mode heat has its own whitelist, so antinuke trust does not matter here.
        // addHeat itself skips the server owner, heat-whitelisted users and Beast Mode off.
        for (const id of new Set(found.map(([, i]) => i.inviterId).filter(Boolean))) {
            if (id !== client.user.id) addHeat(client, guild, "Beast Mode: Dangerous Role Invite", id).catch(noop);
        }

        if (!bad.length) {
            log(`${member.id} came through a trusted invite (or the used invite is unclear)`);
            if (BAN_JOINER_ON_TRUSTED_INVITE) ban(guild.id, member.id, "Antinuke: Joined with a dangerous role invite");
            return;
        }

        log(`Banning ${member.id} and the invite creator`);
        // Everything fires at once, nothing waits for anything else.
        ban(guild.id, member.id, "Antinuke: Joined with a dangerous role invite");
        for (const [code, i] of bad) {
            removeInvite(code, "Antinuke: Dangerous role invite");
            known.delete(code);
        }
        for (const id of new Set(bad.map(([, i]) => i.inviterId).filter(Boolean))) {
            ban(guild.id, id, "Antinuke: Created a dangerous role invite");
        }
    };

    const run = (member) => check(member).catch((e) => console.error("[RoleInvite]", e.message));

    // Ask Discord for the member again in case the role lands without a gateway event.
    const recheck = async (guild, userId) => {
        const raw = await client.rest.get(Routes.guildMember(guild.id, userId)).catch(() => null);
        if (!raw) return;
        const roles = guild.roles.cache.filter((r) => raw.roles.includes(r.id));
        await run({ id: userId, user: raw.user, guild, roles: { cache: roles } });
    };

    client.on("guildMemberAdd", (member) => {
        log(`${member.id} joined, roles at join: ${[...member.roles.cache.keys()].filter((id) => id !== member.guild.id).join(", ") || "none"}`);
        // A new member who already has a dangerous role got it from a role invite,
        // old or new. Ban right away without looking the invite up.
        const { guild } = member;
        if (
            BAN_JOINER_ON_TRUSTED_INVITE &&
            !member.user.bot &&
            client._antinukeCache?.get(guild.id) &&
            !isTrusted(guild, member.id) &&
            member.roles.cache.some((r) => r.id !== guild.id && !r.managed && (r.permissions.bitfield & DANGEROUS) !== 0n)
        ) {
            log(`Banning ${member.id}: joined with a dangerous role`);
            ban(guild.id, member.id, "Antinuke: Joined with a dangerous role invite");
        }
        run(member);
        for (const delay of [1_000, 3_000, 8_000]) {
            setTimeout(() => recheck(member.guild, member.id).catch(noop), delay);
        }
    });
    // The invite's roles can arrive just after the join itself.
    client.on("guildMemberUpdate", (_old, member) => {
        if (Date.now() - member.joinedTimestamp < 15_000) run(member);
    });
};
