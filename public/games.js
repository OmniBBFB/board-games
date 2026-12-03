export const GAMES = [
  {id: 'acquire', name: 'Acquire', minPlayers: 3, maxPlayers: 6, path: '/acquire'},
  {id: 'survive', name: '逃离绝命岛', minPlayers: 2, maxPlayers: 5, path: '/survive'},
  {id: 'harbor', name: '潮汐账本', minPlayers: 2, maxPlayers: 5, path: '/harbor'},
  {id: 'corleone', name: '教父：柯里昂帝国', minPlayers: 2, maxPlayers: 4, path: '/corleone'},
];

export const gamePath = type => GAMES.find(game => game.id === type)?.path ?? '/acquire';
