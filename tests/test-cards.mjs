/**
 * test-cards.mjs — a small hand-made card list for offline tests.
 * Rules text is shortened, and `edhrec_rank` values are made up for testing
 * (real games use Scryfall's live ranks). `first_year` stands in for
 * Scryfall's year search.
 */
const card = (name, type_line, colors, cmc, oracle_text, first_year, edhrec_rank, extra = {}) =>
  ({ name, type_line, colors, cmc, oracle_text, first_year, edhrec_rank, keywords: [], ...extra });

export const TEST_CARDS = [
  card('Supreme Verdict', 'Sorcery', ['W', 'U'], 4, "This spell can't be countered.\nDestroy all creatures.", 2012, 900),
  card('Wrath of God', 'Sorcery', ['W'], 4, "Destroy all creatures. They can't be regenerated.", 1993, 600),
  card('Damnation', 'Sorcery', ['B'], 4, "Destroy all creatures. They can't be regenerated.", 2007, 700),
  card('Anger of the Gods', 'Sorcery', ['R'], 3, 'Anger of the Gods deals 3 damage to each creature. If a creature dealt damage this way would die this turn, exile it instead.', 2013, 1500),
  card('Counterspell', 'Instant', ['U'], 2, 'Counter target spell.', 1993, 150),
  card('Mana Leak', 'Instant', ['U'], 2, 'Counter target spell unless its controller pays {3}.', 1998, 2500),
  card('Lightning Bolt', 'Instant', ['R'], 1, 'Lightning Bolt deals 3 damage to any target.', 1993, 200),
  card("Sphinx's Revelation", 'Instant', ['W', 'U'], 3, 'You gain X life and draw X cards.', 2012, 1200),
  card('Azorius Charm', 'Instant', ['W', 'U'], 2, "Choose one —\n• You gain life equal to the total power of attacking creatures.\n• Draw a card.\n• Put target attacking or blocking creature on top of its owner's library.", 2012, 3000),
  card('Brainstorm', 'Instant', ['U'], 1, 'Draw three cards, then put two cards from your hand on top of your library in any order.', 1995, 250),
  card('Swords to Plowshares', 'Instant', ['W'], 1, 'Exile target creature. Its controller gains life equal to its power.', 1993, 100),
  card('Path to Exile', 'Instant', ['W'], 1, 'Exile target creature. Its controller may search their library for a basic land card, put that card onto the battlefield tapped, then shuffle.', 2009, 300),
  card('Thoughtseize', 'Sorcery', ['B'], 1, 'Target player reveals their hand. You choose a nonland card from it. That player discards that card. You lose 2 life.', 2008, 1100),
  card('Cultivate', 'Sorcery', ['G'], 3, 'Search your library for up to two basic land cards, reveal those cards, put one onto the battlefield tapped and the other into your hand, then shuffle.', 2010, 50),
  card('Lingering Souls', 'Sorcery', ['W'], 3, 'Create two 1/1 white Spirit creature tokens with flying.\nFlashback {1}{B}', 2012, 2000, { keywords: ['Flashback'] }),
  card('Detention Sphere', 'Enchantment', ['W', 'U'], 3, 'When Detention Sphere enters, you may exile another target nonland permanent not named Detention Sphere and all other permanents with that name.', 2012, 1800),
  card('Rhystic Study', 'Enchantment', ['U'], 3, 'Whenever an opponent casts a spell, you may draw a card unless that player pays {1}.', 2000, 20),
  card('Sol Ring', 'Artifact', [], 1, '{T}: Add {C}{C}.', 1993, 1, { produced_mana: ['C'] }),
  card('Command Tower', 'Land', [], 0, "{T}: Add one mana of any color in your commander's color identity.", 2011, 2, { produced_mana: ['W', 'U', 'B', 'R', 'G'] }),
  card('Breeding Pool', 'Land — Forest Island', [], 0, '({T}: Add {G} or {U}.)\nAs Breeding Pool enters, you may pay 2 life. If you don\'t, it enters tapped.', 2005, 400, { produced_mana: ['G', 'U'] }),
  // Lands: all colorless, so they are told apart by the mana they make.
  card('Hallowed Fountain', 'Land — Plains Island', [], 0, "({T}: Add {W} or {U}.)\nAs Hallowed Fountain enters, you may pay 2 life. If you don't, it enters tapped.", 2005, 420, { produced_mana: ['W', 'U'] }),
  card('Glacial Fortress', 'Land', [], 0, 'Glacial Fortress enters tapped unless you control a Plains or an Island.\n{T}: Add {W} or {U}.', 2008, 800, { produced_mana: ['W', 'U'] }),
  card('Celestial Colonnade', 'Land', [], 0, 'Celestial Colonnade enters tapped.\n{T}: Add {W} or {U}.\n{3}{W}{U}: Until end of turn, Celestial Colonnade becomes a 4/4 white and blue Elemental creature with flying and vigilance. It\'s still a land.', 2010, 5200, { produced_mana: ['W', 'U'] }),
  card('Flooded Strand', 'Land', [], 0, '{T}, Pay 1 life, Sacrifice Flooded Strand: Search your library for a Plains or Island card, put it onto the battlefield, then shuffle.', 2003, 300),
  card('Maze of Ith', 'Land', [], 0, '{T}: Untap target attacking creature. Prevent all combat damage that would be dealt to and dealt by that creature this turn.', 1994, 2400),
  card('Wasteland', 'Land', [], 0, '{T}: Add {C}.\n{T}, Sacrifice Wasteland: Destroy target nonbasic land.', 1998, 1300, { produced_mana: ['C'] }),
  card("Gaea's Cradle", 'Legendary Land', [], 0, '{T}: Add {G} for each creature you control.', 1998, 900, { produced_mana: ['G'] }),
  card('Forest', 'Basic Land — Forest', [], 0, '({T}: Add {G}.)', 1993, 10, { produced_mana: ['G'] }),
  card('Mana Confluence', 'Land', [], 0, '{T}, Pay 1 life: Add one mana of any color.', 2014, 700, { produced_mana: ['W', 'U', 'B', 'R', 'G'] }),
  card('Temple of Malady', 'Land', [], 0, 'Temple of Malady enters tapped.\nWhen Temple of Malady enters, scry 1.\n{T}: Add {B} or {G}.', 2014, 1900, { produced_mana: ['B', 'G'] }),
  // Green-blue lands that differ only in their rules text (the Simic Growth Chamber case).
  card('Simic Growth Chamber', 'Land', [], 0, "Simic Growth Chamber enters tapped.\nWhen Simic Growth Chamber enters, return a land you control to its owner's hand.\n{T}: Add {G}{U}.", 2006, 1600, { produced_mana: ['G', 'U'] }),
  card('Simic Guildgate', 'Land — Gate', [], 0, 'Simic Guildgate enters tapped.\n{T}: Add {G} or {U}.', 2013, 1400, { produced_mana: ['G', 'U'] }),
  card('Temple of Mystery', 'Land', [], 0, 'Temple of Mystery enters tapped.\nWhen Temple of Mystery enters, scry 1.\n{T}: Add {G} or {U}.', 2013, 1500, { produced_mana: ['G', 'U'], keywords: ['Scry'] }),
  card('Thornwood Falls', 'Land', [], 0, 'Thornwood Falls enters tapped.\nWhen Thornwood Falls enters, you gain 1 life.\n{T}: Add {G} or {U}.', 2014, 2100, { produced_mana: ['G', 'U'] }),
  card('Hinterland Harbor', 'Land', [], 0, 'Hinterland Harbor enters tapped unless you control a Forest or an Island.\n{T}: Add {G} or {U}.', 2011, 600, { produced_mana: ['G', 'U'] }),
  card('Botanical Sanctum', 'Land', [], 0, 'Botanical Sanctum enters tapped unless you control two or fewer other lands.\n{T}: Add {G} or {U}.', 2016, 1700, { produced_mana: ['G', 'U'] }),
  card('Yavimaya Coast', 'Land', [], 0, '{T}: Add {C}.\n{T}: Add {G} or {U}. Yavimaya Coast deals 1 damage to you.', 2001, 1000, { produced_mana: ['C', 'G', 'U'] }),
  card('Teferi, Hero of Dominaria', 'Legendary Planeswalker — Teferi', ['W', 'U'], 5, '+1: Draw a card. At the beginning of the next end step, untap up to two lands.\n−3: Put target nonland permanent into its owner\'s library third from the top.', 2018, 2200),
  card('Tarmogoyf', 'Creature — Lhurgoyf', ['G'], 2, "Tarmogoyf's power is equal to the number of card types among cards in all graveyards and its toughness is equal to that number plus 1.", 2007, 5000, { power: '*', toughness: '1+*' }),
  card("Death's Shadow", 'Creature — Avatar', ['B'], 1, "Death's Shadow gets -X/-X, where X is your life total.", 2016, 9000, { power: '13', toughness: '13' }),
  card('Llanowar Elves', 'Creature — Elf Druid', ['G'], 1, '{T}: Add {G}.', 1993, 350, { power: '1', toughness: '1' , produced_mana: ['G'] }),
  card('Birds of Paradise', 'Creature — Bird', ['G'], 1, 'Flying\n{T}: Add one mana of any color.', 1993, 450, { power: '0', toughness: '1', keywords: ['Flying'] , produced_mana: ['W', 'U', 'B', 'R', 'G'] }),
  card('Serra Angel', 'Creature — Angel', ['W'], 5, 'Flying\nVigilance', 1993, 6000, { power: '4', toughness: '4', keywords: ['Flying', 'Vigilance'] }),
  card('Baneslayer Angel', 'Creature — Angel', ['W'], 5, 'Flying, first strike, lifelink, protection from Demons and from Dragons', 2009, 2600, { power: '5', toughness: '5', keywords: ['Flying', 'First strike', 'Lifelink'] }),
  card('Shivan Dragon', 'Creature — Dragon', ['R'], 6, 'Flying\n{R}: Shivan Dragon gets +1/+0 until end of turn.', 1993, 7000, { power: '5', toughness: '5', keywords: ['Flying'] }),
  card('Goblin Guide', 'Creature — Goblin Scout', ['R'], 1, 'Haste\nWhenever Goblin Guide attacks, defending player reveals the top card of their library. If it\'s a land card, that player puts it into their hand.', 2009, 4000, { power: '2', toughness: '2', keywords: ['Haste'] }),
  card('Snapcaster Mage', 'Creature — Human Wizard', ['U'], 2, 'Flash\nWhen Snapcaster Mage enters, target instant or sorcery card in your graveyard gains flashback until end of turn.', 2011, 800, { power: '2', toughness: '1', keywords: ['Flash'] }),
  card('Wurmcoil Engine', 'Artifact Creature — Phyrexian Wurm', [], 6, 'Deathtouch, lifelink\nWhen Wurmcoil Engine dies, create a 3/3 colorless Phyrexian Wurm artifact creature token with deathtouch and another 3/3 colorless Phyrexian Wurm artifact creature token with lifelink.', 2011, 650, { power: '6', toughness: '6', keywords: ['Deathtouch', 'Lifelink'] }),
  {
    name: 'Delver of Secrets // Insectile Aberration', cmc: 1, first_year: 2011, edhrec_rank: 3500,
    keywords: ['Transform', 'Flying'],
    card_faces: [
      { name: 'Delver of Secrets', type_line: 'Creature — Human Wizard', colors: ['U'], power: '1', toughness: '1', oracle_text: 'At the beginning of your upkeep, look at the top card of your library. You may reveal that card. If an instant or sorcery card is revealed this way, transform Delver of Secrets.' },
      { name: 'Insectile Aberration', type_line: 'Creature — Human Insect', colors: ['U'], power: '3', toughness: '2', oracle_text: 'Flying' }
    ]
  }
];
