// Small print-style emblems share the same silhouettes on shops and supply piles.
const paths={
  job:'M5 2h10l4 4v16H5z M14 2v5h5 M8 11h8 M8 15h6',
  booze:'M9 2h5v5l3 4v10H6V11l3-4z M7 14h9',
  gun:'M3 7h18v5H11l-3 7H4l3-8H3z',
  bloodMoney:'M2 6h20v13H2z M8 6l-4 5m12 8 4-5 M12 9q-5 6 0 7q5-1 0-7z',
  narcotics:'M8 4a5 5 0 017 7l-6 7a5 5 0 01-7-7z M6 8l7 7',
  suitcase:'M2 8h20v12H2z M8 8V5h8v3 M2 13h20 M10 13v2h4v-2',
  cash:'M2 5h20v14H2z M12 8a3 4 0 100 8a3 4 0 100-8z M5 10v4m14-4v4',
  first:'M5 20l2-7 5-5-3 1-4 3-2-3 5-6 2-2 1 3q9 1 8 16z',
  exchange:'M3 8h17l-4-4m4 12H3l4 4',
};
export function emblem(icon,title) {
  const key=icon.startsWith('money')?'cash':paths[icon]?icon:'exchange';
  const badge=document.createElement('span');
  badge.className='emblem emblem-'+key; badge.title=title; badge.setAttribute('aria-label',title);
  badge.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+paths[key]+'"/></svg>';
  return badge;
}
export function income(icons,supply,label,priorIcons=[]) {
  const cash={...supply.cash},goods={...supply.goods};
  let amount=0, banked=0, jobs=supply.jobs+supply.discardedJobs;
  const collected=new Map(), choices=[];
  function count(key) {collected.set(key,(collected.get(key) || 0)+1);}
  // Earlier claims use the same finite piles. Their totals belong to the other family.
  for(const [i,icon] of [...priorIcons,...icons].entries()) {
    const mine=i>=priorIcons.length;
    if(/^money[1235]$/.test(icon) || icon==='bank1') {
      const value=[5,3,2,1].find(v=>v<=Number(icon.at(-1)) && cash[v]>0);
      if(value){cash[value]--;
        if(mine && icon==='bank1') banked+=value;
        else if(mine) amount+=value;}
    } else if(['gun','booze','bloodMoney','narcotics'].includes(icon)) {
      if(goods[icon]>0){goods[icon]--;if(mine) count(label(icon));}
    } else if(icon==='job') {
      if(jobs>0){jobs--;if(mine) count('任务牌');}
    } else if(mine) choices.push(label(icon));
  }
  const summary=[...(amount?['现金 $'+amount]:[]),...(banked?['入箱 $'+banked]:[]),...Array.from(collected,([key,n])=>key+' ×'+n)];
  return [summary.join('，') || '无直接资源',choices.length?'另可执行：'+choices.join('、'):''].filter(Boolean).join('；');
}
