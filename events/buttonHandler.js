const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  ChannelType,
  PermissionFlagsBits
} = require('discord.js');
const db = require('../utils/db');
const {
  confirmationButtonId,
  parseListingButtonId,
  parseLegacyTradeAcceptId
} = require('../utils/tradeIds');

async function openLegacyTradeChannel(interaction, ownerId, mmRequested) {
  if (ownerId === interaction.user.id) {
    return interaction.reply({ content: '❌ Tu ne peux pas ouvrir un trade avec toi-même.', ephemeral: true });
  }
  await interaction.deferReply({ ephemeral: true });
  const config = db.getConfig(interaction.guildId);
  const permissionOverwrites = [
    { id: interaction.guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
    ...[ownerId, interaction.user.id].map(id => ({
      id,
      allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory]
    }))
  ];
  const mmRoles = mmRequested ? config.mm_roles : [];
  for (const roleId of mmRoles) {
    permissionOverwrites.push({
      id: roleId,
      allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory]
    });
  }
  try {
    const channel = await interaction.guild.channels.create({
      name: `trade-${interaction.user.username}`.toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0, 90),
      type: ChannelType.GuildText,
      permissionOverwrites
    });
    await channel.send(`<@${ownerId}> <@${interaction.user.id}>${mmRoles.map(id => ` <@&${id}>`).join('')}\n🤝 Salon privé créé pour organiser votre trade.`);
    await interaction.editReply({ content: `✅ Salon privé créé : <#${channel.id}>` });
  } catch (error) {
    console.error('Erreur création du salon de trade historique :', error);
    await interaction.editReply({ content: "❌ Impossible de créer le salon privé. Vérifie les permissions du bot." });
  }
}

async function openTradeChannel(interaction, listingId) {
  const ad = db.getAd(listingId);
  if (!ad || ad.guild_id !== interaction.guildId || ad.status !== 'OPEN') {
    return interaction.reply({ content: "❌ Cette annonce n'est plus disponible.", ephemeral: true });
  }
  if (ad.user_id === interaction.user.id) {
    return interaction.reply({ content: "❌ Tu ne peux pas interagir avec ta propre annonce.", ephemeral: true });
  }

  await interaction.deferReply({ ephemeral: true });
  const config = db.getConfig(interaction.guildId);
  const participants = [ad.user_id, interaction.user.id];
  const permissionOverwrites = [
    { id: interaction.guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
    ...participants.map(id => ({
      id,
      allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory]
    }))
  ];
  const mmRoles = ad.middleman === 'Oui' ? config.mm_roles : [];
  for (const roleId of mmRoles) {
    permissionOverwrites.push({
      id: roleId,
      allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory]
    });
  }

  try {
    const channel = await interaction.guild.channels.create({
      name: `trade-${listingId.toLowerCase()}`.slice(0, 100),
      type: ChannelType.GuildText,
      topic: `Trade listing ${listingId} • ${participants.join(',')}`,
      permissionOverwrites
    });
    db.createTradeSession({
      channel_id: channel.id,
      listing_id: listingId,
      guild_id: interaction.guildId,
      creator_id: ad.user_id,
      partner_id: interaction.user.id
    });

    const embed = new EmbedBuilder()
      .setTitle(ad.type === 'SELL' ? '🛒 Récapitulatif de l’offre' : '🔎 Récapitulatif de la recherche')
      .setColor(config.embed_color)
      .setDescription(
        `**${ad.item_name}**\n` +
        `📦 Quantité : ${ad.quantity}\n💰 ${ad.type === 'SELL' ? 'Prix' : 'Budget'} : ${ad.min_price} - ${ad.max_price}\n` +
        `💳 Paiement : ${ad.payment}\n🛡️ Middleman : ${ad.middleman}\n\n` +
        `⭐ Réputation <@${ad.user_id}> : **${db.getReputation(interaction.guildId, ad.user_id)}**\n` +
        `⭐ Réputation <@${interaction.user.id}> : **${db.getReputation(interaction.guildId, interaction.user.id)}**`
      )
      .setFooter({ text: `Annonce ${listingId}` });
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(confirmationButtonId(listingId))
        .setLabel('✅ Échange réussi (+1 Rép)')
        .setStyle(ButtonStyle.Success)
    );
    const mmMention = mmRoles.map(id => `<@&${id}>`).join(' ');
    await channel.send({
      content: `<@${ad.user_id}> <@${interaction.user.id}>${mmMention ? ` ${mmMention}` : ''}`,
      embeds: [embed],
      components: [row]
    });
    await interaction.editReply({ content: `✅ Salon privé créé : <#${channel.id}>` });
  } catch (error) {
    console.error('Erreur création du salon de trade :', error);
    await interaction.editReply({ content: "❌ Impossible de créer le salon privé. Vérifie les permissions du bot." });
  }
}

async function confirmSuccessfulTrade(interaction, listingId) {
  const session = db.getTradeSession(interaction.channelId);
  if (!session || session.listing_id !== listingId) {
    return interaction.reply({ content: "❌ Cette confirmation de trade n'est pas valide.", ephemeral: true });
  }

  const result = db.confirmTradeSession(interaction.channelId, interaction.user.id);
  if (result.error) {
    return interaction.reply({ content: "❌ Seuls les deux participants peuvent confirmer cet échange.", ephemeral: true });
  }
  if (!result.complete) {
    return interaction.reply({ content: '✅ Confirmation enregistrée. En attente de la confirmation de l’autre participant.', ephemeral: true });
  }

  const ad = db.getAd(listingId);
  if (!ad || !db.closeAd(listingId)) {
    return interaction.reply({ content: '🔒 Cet échange a déjà été clôturé.', ephemeral: true });
  }

  db.addReputation(session.guild_id, session.creator_id, 1);
  db.addReputation(session.guild_id, session.partner_id, 1);
  if (ad.message_id && ad.channel_id) {
    try {
      const channel = await interaction.guild.channels.fetch(ad.channel_id);
      const message = await channel.messages.fetch(ad.message_id);
      const components = message.components.map(row => new ActionRowBuilder().addComponents(
        row.components.map(component => ButtonBuilder.from(component).setDisabled(true))
      ));
      const embeds = message.embeds.map(original => EmbedBuilder.from(original).setFooter({ text: '🔒 Échange terminé' }));
      await message.edit({ embeds, components });
    } catch (error) {
      console.error(`Impossible de clôturer le message de l'annonce ${listingId}:`, error.message);
    }
  }

  await interaction.reply({ content: '🎉 Les deux participants ont confirmé. Annonce clôturée et réputation mise à jour.' });
}

async function handleLegacyDmButton(interaction, adId) {
  const ad = db.getAd(adId);
  if (!ad) return interaction.reply({ content: "❌ Cette annonce n'existe plus ou est introuvable.", ephemeral: true });
  if (ad.user_id === interaction.user.id) {
    return interaction.reply({ content: '❌ Tu ne peux pas interagir avec ta propre annonce.', ephemeral: true });
  }

  await interaction.deferReply({ ephemeral: true });
  try {
    const owner = await interaction.client.users.fetch(ad.user_id);
    const body = `**${ad.item_name}** • annonce ${ad.id}`;
    await interaction.user.send(`Tu as indiqué être intéressé par cette annonce :\n\n${body}\nAuteur : <@${ad.user_id}>`);
    await owner.send(`🔔 <@${interaction.user.id}> est intéressé par ton annonce :\n\n${body}`);
    await interaction.editReply({ content: '✅ Messages envoyés aux deux parties. Vérifie tes messages privés.' });
  } catch (err) {
    console.error('Error sending DM:', err);
    await interaction.editReply({ content: "❌ Impossible d'envoyer un message privé. L'un des deux utilisateurs a peut-être bloqué les messages privés du bot." });
  }
}

module.exports = async interaction => {
  if (interaction.isStringSelectMenu() && interaction.customId === 'boost_select_listing') {
    await interaction.deferReply({ ephemeral: true });
    return require('../commands/boost').boostAd(interaction, interaction.values[0]);
  }
  if (!interaction.isButton()) return;

  const listingId = parseListingButtonId(interaction.customId);
  if (listingId) return openTradeChannel(interaction, listingId);

  const legacyTrade = parseLegacyTradeAcceptId(interaction.customId);
  if (legacyTrade) {
    return openLegacyTradeChannel(interaction, legacyTrade.userId, legacyTrade.mmRequested);
  }

  const confirmationMatch = interaction.customId.match(/^trade_confirm_success_(.+)$/);
  if (confirmationMatch) return confirmSuccessfulTrade(interaction, confirmationMatch[1]);

  if (interaction.customId.startsWith('mp_')) {
    return handleLegacyDmButton(interaction, interaction.customId.slice(3));
  }
};
