// The one whitelist for antinuke and automod: { userId: [permission keys] } per server.
const ANTINUKE = [
    ["ban", "Anti Ban"], ["unban", "Anti Unban"], ["kick", "Anti Kick / Prune"], ["botadd", "Anti Bot Add"],
    ["chcreate", "Anti Channel Create"], ["chdelete", "Anti Channel Delete"], ["chupdate", "Anti Channel Update"],
    ["rolecreate", "Anti Role Create"], ["roledelete", "Anti Role Delete"], ["roleupdate", "Anti Role Update"],
    ["memberupdate", "Anti Member Update"], ["everyone", "Anti Everyone/Here Ping"], ["guildupdate", "Anti Guild Update"],
    ["whcreate", "Anti Webhook Create"], ["whdelete", "Anti Webhook Delete"], ["whupdate", "Anti Webhook Update"],
    ["integration", "Anti Integration"], ["events", "Anti Scheduled Events"], ["linkedrole", "Anti Linked Role"],
    ["lockrole", "Anti Locked Role"], ["invite", "Anti Role Invite"], ["raid", "Anti Raid"],
];
const AUTOMOD = [
    ["am_promotion", "Anti Server Promotion"], ["am_links", "Anti Links"], ["am_spam", "Anti Spam"],
    ["am_massMention", "Anti Mass Mention"], ["am_massImages", "Anti Mass Images"], ["am_massForward", "Anti Mass Forward"],
    ["am_abuse", "Anti Abuse"], ["am_nsfw", "Anti NSFW Words"], ["am_nsfwImages", "Anti NSFW Media"],
    ["am_caps", "Anti Caps"], ["am_emojiSpam", "Anti Emoji Spam"], ["am_customFilter", "Anti Custom Filter"],
];
const keys = (list) => list.map(([k]) => k);

// Audit log action type -> permission
const ACTIONS = {
    1: "guildupdate", 10: "chcreate", 11: "chupdate", 12: "chdelete", 20: "kick", 21: "kick", 22: "ban", 23: "unban",
    25: "memberupdate", 28: "botadd", 30: "rolecreate", 31: "roleupdate", 32: "roledelete", 50: "whcreate",
    51: "whupdate", 52: "whdelete", 80: "integration", 81: "integration", 82: "integration", 100: "events",
    101: "events", 102: "events", 121: "linkedrole", 122: "linkedrole", 123: "linkedrole",
};

const cache = new Map(); // guildId -> Map(userId -> Set)

// First use in a server: carry the old whitelists over, so nobody loses access.
const migrate = (client, gid) => {
    const data = {};
    const give = (ids, perms) => {
        for (const id of Array.isArray(ids) ? ids : []) data[id] = [...new Set([...(data[id] || []), ...perms])];
    };
    give(client.lmdbGet(`whitelist_${gid}`), keys(ANTINUKE));
    give(client.lmdbGet(`authorizedBots_${gid}`), keys(ANTINUKE));
    give(client.lmdbGet(`amwhitelist_${gid}`), keys(AUTOMOD));
    if (Object.keys(data).length) client.lmdbSet(`wl2_${gid}`, data);
    return data;
};

const load = (client, gid) => {
    let users = cache.get(gid);
    if (!users) {
        const data = client.lmdbGet(`wl2_${gid}`) || migrate(client, gid);
        users = new Map(Object.entries(data).map(([id, p]) => [id, new Set(p)]));
        cache.set(gid, users);
    }
    return users;
};

const has = (client, gid, uid, perm) => !!load(client, gid).get(uid)?.has(perm);
const get = (client, gid, uid) => [...(load(client, gid).get(uid) || [])];
// Fully trusted = every antinuke permission.
const isFull = (client, gid, uid) => keys(ANTINUKE).every((k) => has(client, gid, uid, k));

const write = (client, gid) =>
    client.lmdbSet(`wl2_${gid}`, Object.fromEntries([...load(client, gid)].map(([id, p]) => [id, [...p]])));

const set = (client, gid, uid, perms) => {
    const users = load(client, gid);
    if (perms.length) users.set(uid, new Set(perms));
    else users.delete(uid);
    write(client, gid);
};

const reset = (client, gid) => {
    load(client, gid).clear();
    write(client, gid);
};

module.exports = { ANTINUKE, AUTOMOD, ACTIONS, keys, load, has, get, isFull, set, reset };
