import { EPHEMERAL_FLAG, INTERACTION_RESPONSE_TYPE } from './tickets.js';

const CONFIRM_PREFIX = 'withdraw:confirm:';

export const WITHDRAW_COMMAND = {
  name: 'withdraw',
  description: "Cancel your team's Kaani Cup registration",
  type: 1,
  contexts: [0],
};

// Removes the Participant role from every listed player, then deletes the team. Roles go first so a
// Discord failure leaves the registration intact instead of leaving players with a stale role.
export async function removeTeam(team, { db, discord }) {
  await Promise.all(
    [team.discord1Id, team.discord2Id].filter(Boolean).map((id) => discord.removeRole(id))
  );
  return db.deleteTeam(team.id);
}

function interactionUserId(interaction) {
  return interaction.member?.user?.id ?? interaction.user?.id;
}

// Returns the caller's team, or the reason they cannot withdraw.
async function findOwnTeam(userId, db) {
  const [teams, results] = await Promise.all([db.listTeams(), db.listResults()]);
  const team = teams.find((t) => t.discord1Id === userId || t.discord2Id === userId);
  if (!team) return { error: "You're not on a registered team." };
  if (results.length > 0) {
    return { error: 'The tournament has started, so registrations can no longer be cancelled here. Open a ticket in #support.' };
  }
  return { team };
}

async function askToConfirm(interaction, { discord, db }) {
  const { team, error } = await findOwnTeam(interactionUserId(interaction), db);
  await discord.editInteractionResponse(interaction.application_id, interaction.token, team
    ? {
        content: `Cancel the registration for **${team.name}**? Both players lose the Participant role and the slot opens up for another duo.`,
        components: [{
          type: 1,
          components: [{ type: 2, style: 4, label: 'Yes, cancel our registration', custom_id: `${CONFIRM_PREFIX}${team.id}` }],
        }],
      }
    : { content: error });
}

async function confirmWithdraw(interaction, { discord, db, env }) {
  const userId = interactionUserId(interaction);
  const { team, error } = await findOwnTeam(userId, db);
  const reply = (content) =>
    discord.editInteractionResponse(interaction.application_id, interaction.token, { content });

  if (!team) return reply(error);
  // The button names a team id; only act if it is still the clicker's own team.
  if (interaction.data.custom_id !== `${CONFIRM_PREFIX}${team.id}`) {
    return reply('This button is out of date. Run /withdraw again.');
  }
  try {
    await removeTeam(team, { db, discord });
  } catch (err) {
    console.error('[withdraw] Failed to withdraw team:', err);
    return reply('Could not cancel the registration right now. Try again in a minute or open a ticket.');
  }
  await reply(`**${team.name}** has been withdrawn from the Kaani Cup.`);
  // The withdrawal already happened, so a failed log post is only reported, not surfaced.
  await discord
    .postMessage(env.DISCORD_TICKET_LOGS_CHANNEL_ID, {
      content: `🚪 **${team.name}** withdrew (by <@${userId}>).`,
      allowed_mentions: { parse: [] },
    })
    .catch((err) => console.error('[withdraw] Failed to log withdrawal:', err));
}

export function isWithdrawButton(interaction) {
  return String(interaction.data?.custom_id ?? '').startsWith(CONFIRM_PREFIX);
}

export function handleWithdrawInteraction(interaction, deps) {
  const work = isWithdrawButton(interaction) ? confirmWithdraw : askToConfirm;
  deps.ctx.waitUntil(work(interaction, deps));
  return {
    type: INTERACTION_RESPONSE_TYPE.DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE,
    data: { flags: EPHEMERAL_FLAG },
  };
}
