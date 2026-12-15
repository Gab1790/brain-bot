const {
    SlashCommandBuilder,
    EmbedBuilder,
    ActionRowBuilder,
    StringSelectMenuBuilder
} = require('discord.js');
const db = require('../utils/db');

async function boostAd(interaction, adId) {
    const ad = db.getAd(adId);
    if (!ad || ad.guild_id !== interaction.guildId || ad.user_id !== interaction.user.id || ad.status !== 'OPEN') {
        return interaction.editReply({ content: "❌ Cette annonce n'est plus active ou ne t'appartient pas." });
    }

    const result = db.setAdBoost(adId);
    if (result.error === 'cooldown') {
        const remainingHours = Math.ceil(result.remaining / (60 * 60 * 1000));
        return interaction.editReply({ content: `⏳ Tu pourras booster une autre annonce dans environ ${remainingHours} heure(s).` });
    }
    if (result.error) {
        return interaction.editReply({ content: "❌ Cette annonce n'est plus active." });
    }

    if (ad.message_id && ad.channel_id) {
        try {
            const channel = await interaction.guild.channels.fetch(ad.channel_id);
            const message = await channel.messages.fetch(ad.message_id);
            const originalEmbed = message.embeds[0];
            if (originalEmbed) {
                const boostedEmbed = EmbedBuilder.from(originalEmbed);
                if (!originalEmbed.title?.startsWith('⭐ BOOSTÉ • ')) {
                    boostedEmbed.setTitle(`⭐ BOOSTÉ • ${originalEmbed.title || 'Annonce'}`);
                }
                await message.edit({ embeds: [boostedEmbed] });
            }
        } catch (err) {
            console.error(`Impossible de mettre à jour le message boosté pour ${adId}:`, err.message);
        }
    }

    const expiresTimestamp = Math.floor(result.expiresAt / 1000);
    return interaction.editReply({
        content: `⭐ L'annonce \`${adId}\` est boostée jusqu'à <t:${expiresTimestamp}:F> (<t:${expiresTimestamp}:R>).`
    });
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('boost')
        .setDescription('Mettre en avant une de tes annonces actives pendant 24h'),

    async execute(interaction) {
        const ads = db.getOpenAdsByUser(interaction.guildId, interaction.user.id);
        if (!ads.length) {
            return interaction.reply({ content: "📭 Tu n'as aucune annonce active à booster.", ephemeral: true });
        }

        await interaction.deferReply({ ephemeral: true });
        if (ads.length === 1) {
            return boostAd(interaction, ads[0].id);
        }

        const menu = new StringSelectMenuBuilder()
            .setCustomId('boost_select_listing')
            .setPlaceholder('Choisis une annonce à booster')
            .addOptions(ads.slice(0, 25).map(ad => ({
                label: (ad.item_name || ad.id).slice(0, 100),
                description: `${ad.type === 'SELL' ? 'Vente' : 'Recherche'} • ${ad.id}`.slice(0, 100),
                value: ad.id
            })));

        return interaction.editReply({
            content: 'Sélectionne l’annonce à booster :',
            components: [new ActionRowBuilder().addComponents(menu)]
        });
    },

    boostAd
};
