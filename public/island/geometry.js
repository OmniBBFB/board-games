// Keep physical IDs stable so the forty departure-island spaces never shift.
// Labels count from the first playable hex in each printed row.
export const cellId = (column,row) => String.fromCharCode(65+row)+(column+1);
const cell = (column,row,start=0) => ({id:cellId(column,row),label:cellId(column-start,row),column,row,x:column+(row%2)/2,y:row});
export const CELLS = Array.from({length:13},(_,row)=>{
  const start=row===0||row===12?3:1;
  const length=row===0||row===12?7:row%2?10:11;
  return Array.from({length},(_,i)=>cell(start+i,row,start));
}).flat();
export const ISLAND = [[3,4,7],[4,4,8],[5,2,9],[6,3,9],[7,2,9],[8,4,8],[9,4,7]].flatMap(([row,start,end])=>Array.from({length:end-start+1},(_,i)=>cellId(start+i,row))).filter(id=>id!=='G7');
export const SERPENT_STARTS = ['B2','C12','G7','K2','L11'];
// Rescue islands are shore regions outside the 129 playable hexes.
// Only the two outer hexes in each corner reach the shore. Keep the beach
// clear of the top/bottom row and the inner second-row hex as well visually.
const northwest=[[80,10],[168,10],[168,44],[138,44],[108,61.32],[108,113.28],[78,130.6],[78,165.24],[70,165.24],[70,20]];
export const SHORES = [
  ['nw','西北救援岛',['B2','C2'],false,false],
  ['ne','东北救援岛',['B11','C12'],true,false],
  ['sw','西南救援岛',['K2','L2'],false,true],
  ['se','东南救援岛',['K12','L11'],true,true]
].map(([corner,label,entrances,flipX,flipY])=>({
  id:'rescue-'+corner,label,entrances,
  x:((flipX?816-135:135)-48)/60,y:((flipY?711.52-34:34)-44)/51.96,
  outline:northwest.map(([x,y])=>[flipX?816-x:x,flipY?711.52-y:y])
}));
export const RESCUES = SHORES.map(s=>s.id);
export const CELL = Object.fromEntries([...CELLS,...SHORES].map(c=>[c.id,c]));
function adjacent(cells,lookup,shores,id) {
  const c=lookup[id];if(!c)return [];
  if(c.entrances)return [...c.entrances];
  return [...cells.filter(other=>other.id!==id&&Math.abs(other.row-c.row)<=1&&Math.hypot(other.x-c.x,(other.y-c.y)*Math.sqrt(3)/2)<1.01).map(other=>other.id),...shores.filter(s=>s.entrances.includes(id)).map(s=>s.id)];
}
export const neighbours = id => adjacent(CELLS,CELL,SHORES,id);
const current={version:2,cells:CELLS,cell:CELL,rescues:RESCUES,shores:SHORES,neighbours,viewBox:'66 0 684 728'};
// Games whose start event predates layoutVersion retain their original graph.
const legacyCells=Array.from({length:13},(_,row)=>Array.from({length:row%2?12:13},(_,column)=>cell(column,row))).flat();
const legacyCell=Object.fromEntries(legacyCells.map(c=>[c.id,c]));
const legacy={version:1,cells:legacyCells,cell:legacyCell,rescues:['A1','A2','B1','A12','A13','B12','M1','M2','L1','M12','M13','L12'],shores:[],neighbours:id=>adjacent(legacyCells,legacyCell,[],id),viewBox:'0 0 816 728'};
export const layoutFor = version => version===1?legacy:current;
export const terrainName = {water:'海水',beach:'沙滩',forest:'森林',mountain:'山地',rescue:'救援岛',volcano:'火山'};
