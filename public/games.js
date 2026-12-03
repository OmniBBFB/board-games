export const GAMES = [
  {id: 'acquire', name: 'Acquire', minPlayers: 3, maxPlayers: 6, path: '/acquire'},
  {id: 'survive', name: '逃离绝命岛', minPlayers: 2, maxPlayers: 5, path: '/survive'},
  {id: 'harbor', name: '潮汐账本', minPlayers: 3, maxPlayers: 4, path: '/harbor'},
];

export const gamePath = type => GAMES.find(game => game.id === type)?.path ?? '/acquire';
