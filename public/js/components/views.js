import {$,svg} from "../utils.js";import {GRID,LIST} from "../config.js";
export function views(id,isList,set){
 $(id).innerHTML=`<button class="vb ${isList?"":"on"}" aria-label="Grid view" data-l="0">${svg(GRID)}</button><button class="vb ${isList?"on":""}" aria-label="List view" data-l="1">${svg(LIST)}</button>`;
 $(id).onclick=e=>{const b=e.target.closest("button");if(!b)return;set(b.dataset.l==="1");views(id,b.dataset.l==="1",set)};
}
