const { PermissionFlagsBits: P } = require("discord.js");

// Roles with any of these can never be given through a custom command.
const DANGEROUS = [
    P.Administrator, P.BanMembers, P.KickMembers, P.ModerateMembers,
    P.ManageGuild, P.ManageChannels, P.ManageRoles, P.ManageWebhooks,
    P.ManageMessages, P.ManageThreads, P.ManageNicknames, P.MentionEveryone,
    P.ManageGuildExpressions, P.ManageEvents, P.ViewAuditLog,
    P.MoveMembers, P.MuteMembers, P.DeafenMembers,
];

const cache = new Map(); // guildId -> { roles: { name: roleId }, reqrole, logs }
const empty = () => ({ roles: {}, reqrole: null, logs: null });

const get = (client, guildId) => {
    if (!cache.has(guildId)) cache.set(guildId, { ...empty(), ...client.lmdbGet(`customrole_${guildId}`) });
    return cache.get(guildId);
};

const save = (client, guildId, changes) => {
    const next = { ...get(client, guildId), ...changes };
    cache.set(guildId, next);
    client.lmdbSet(`customrole_${guildId}`, next);
};

const reset = (client, guildId) => {
    cache.set(guildId, empty());
    client.lmdbDel(`customrole_${guildId}`);
};

const isOwner = (client, guild, userId) =>
    userId === guild.ownerId ||
    !!client.config?.owner?.includes(userId) ||
    client.lmdbGet(`ownerPermit1_${guild.id}`) === userId ||
    client.lmdbGet(`ownerPermit2_${guild.id}`) === userId;

// Why this role cannot be given, or null when it is safe.
const problem = (guild, role) => {
    if (!role || role.id === guild.id) return "That role does not exist.";
    if (role.managed) return "That role belongs to a bot or integration.";
    if (role.permissions.any(DANGEROUS, false)) return "That role has dangerous permissions.";
    if (!role.editable) return "That role is above my highest role, or I lack Manage Roles.";
    return null;
};

module.exports = { get, save, reset, isOwner, problem };
