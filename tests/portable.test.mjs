import assert from "node:assert/strict";
import test from "node:test";
import {action,view} from "../src/virtual_pc.ts";
function setup(){
 const state={computer:{enabled:false,starts:2,share:false,moodLink:false,history:[]}};
 const before=view(state).portable;
 const data=structuredClone(before);
 data.favorite="beat";
 data.saves.beat={rounds:12,wins:5,best:99};
 return {state,before,data};
}
test("portable stats rollback survives reload, preserves daily caps and permissions",()=>{
 const {state,before,data}=setup();
 action(state,{},"pc_import",{before,data});
 const loaded=JSON.parse(JSON.stringify(state));
 assert.deepEqual(view(loaded).portable,data);
 assert.equal(view(loaded).starts,2);
 for(const key of ["enabled","auto","share","moodLink"])assert.equal(view(loaded)[key],false);
 assert.throws(()=>action(loaded,{},"pc_import",{before,data}));
 action(loaded,{},"pc_undo",{before:data});
 assert.deepEqual(view(loaded).portable,before);
 assert.equal(view(loaded).canUndo,false);
});
test("malformed and live imports rejected",()=>{
 const {state,before,data}=setup();
 for(const bad of [{wins:15},{rounds:1.4},{best:101},{wins:true},{extra:1}]){
   const other=structuredClone(data);Object.assign(other.saves.beat,bad);
   assert.throws(()=>action(state,{},"pc_import",{before,data:other}));
 }
 assert.throws(()=>action(state,{},"pc_import",{before,data:{...data,auto:true}}));
 action(state,{},"power",true);
 assert.throws(()=>action(state,{},"pc_import",{before,data}));
 assert.deepEqual(view(state).portable,before);
});
