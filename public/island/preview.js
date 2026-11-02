import {ISLAND,CELL} from './geometry.js';
export function miniature() {
  return '<svg viewBox="70 60 510 460" class="mini-island board-map" role="img" aria-label="沙滩、森林与山地组成的出发岛"><g>'+ISLAND.map((id,i)=>{const c=CELL[id],x=c.x*52,y=c.y*45;return '<g transform="translate('+x+' '+y+')" class="mini-terrain '+(['forest','beach','beach','mountain'][i%4])+'"><path d="M0-29 25-14 25 14 0 29-25 14-25-14Z"/>'+(i%7===0?'<circle r="8" class="preview-explorer"/>':'')+'</g>';}).join('')+'</g></svg>';
}
