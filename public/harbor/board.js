export const CARGO = {grain: '谷物', timber: '木料', cloth: '棉布'};

export const DOCKS = [
  {id: 'rail', name: '北站', cargo: 'grain', x: 14, y: 24},
  {id: 'terrace', name: '红砖巷', cargo: 'cloth', x: 51, y: 13},
  {id: 'works', name: '东工场', cargo: 'timber', x: 86, y: 28},
  {id: 'market', name: '钟楼市集', cargo: 'grain', x: 63, y: 36},
  {id: 'pier', name: '三号码头', cargo: 'cloth', x: 22, y: 56},
  {id: 'headland', name: '灯塔湾', cargo: 'timber', x: 82, y: 64},
];

export const ROUTES = [
  ['rail', 'terrace'], ['rail', 'pier'], ['terrace', 'market'], ['terrace', 'works'],
  ['pier', 'market'], ['pier', 'headland'], ['market', 'works'], ['works', 'headland'],
].map(([from, to]) => ({id: `${from}-${to}`, from, to}));
