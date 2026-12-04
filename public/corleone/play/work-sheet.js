import {button,node} from './kit.js';

const rows=[
  ['工作事项','负责组','交付物','进度','计划完成','本周跟进'],
  ['需求范围复核','产品','需求清单','已完成','12/07','补充验收口径'],
  ['接口字段对齐','开发','字段对照表','已完成','12/08','已同步至测试组'],
  ['首轮样例整理','数据','样例记录','进行中','12/09','补齐边界样例'],
  ['联调环境确认','开发','环境清单','进行中','12/09','确认配置版本'],
  ['回归用例更新','测试','测试用例','进行中','12/10','覆盖主要流程'],
  ['异常记录归档','测试','问题清单','待开始','12/10','按优先级整理'],
  ['说明文档校对','产品','交付说明','待开始','12/11','统一字段命名'],
  ['周度评审准备','项目','评审材料','待开始','12/11','汇总待确认事项'],
];

function sheetContent(){
  const pane=node('div','','work-sheet');pane.hidden=true;
  pane.setAttribute('role','region');pane.setAttribute('aria-label','项目周计划');
  const head=node('header','','work-head');
  head.append(node('span','▦','sheet-mark'),node('h1','项目周计划.xlsx'));
  const formula=node('div','','formula');formula.append(node('span','A1'),node('i','ƒx'),node('span',rows[0][0]));
  const scroller=node('div','','worksheet-scroll'),table=node('table');
  const cols=document.createElement('colgroup');
  for(let i=0;i<=16;i++)cols.append(document.createElement('col'));
  table.append(cols);
  const letters=table.createTHead().insertRow();letters.append(node('th',''));
  for(const letter of 'ABCDEFGHIJKLMNOP')letters.append(node('th',letter));
  const body=table.createTBody();
  for(let i=0;i<48;i++){
    const tr=body.insertRow();tr.append(node('th',String(i+1)));
    for(let j=0;j<16;j++)tr.append(node('td',rows[i]?.[j]||''));
  }
  scroller.append(table);
  const tabs=node('footer','','sheet-tabs');tabs.append(node('b','本周计划'));
  pane.append(head,formula,scroller,tabs);
  return pane;
}

// Keep the cover outside the live game subtree so SSE redraws cannot uncover it.
export function installWorkSheet(screen){
  const root=screen.getRootNode(),originalTitle=document.title;
  let pane,close,needsAction=false;
  function updateTitle(){
    const label=screen.inert?'项目周计划.xlsx':originalTitle;
    document.title=needsAction?'到你啦 · '+label:label;
  }
  function setOpen(open){
    if(!pane){
      pane=sheetContent();root.append(pane);
      close=button('返回',()=>setOpen(false),'sheet-return');close.title='返回牌桌（Esc）';
      pane.querySelector('header').append(close);
    }
    pane.hidden=!open;screen.inert=open;
    updateTitle();
    const focus=open?close:screen.querySelector('.work-toggle');
    focus?.focus({preventScroll:true});
  }
  document.addEventListener('keydown',event=>{
    if(event.repeat||event.isComposing||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return;
    if(pane && !pane.hidden && event.key==='Escape'){event.preventDefault();setOpen(false);return;}
    const target=event.composedPath()[0];
    if(event.key.toLowerCase()==='b' && !target.isContentEditable && !target.closest?.('input,textarea,select')){
      event.preventDefault();setOpen(!pane||pane.hidden);
    }
  });
  return {
    open:()=>setOpen(true),
    setTurnReminder(value){needsAction=value;updateTitle();}
  };
}
