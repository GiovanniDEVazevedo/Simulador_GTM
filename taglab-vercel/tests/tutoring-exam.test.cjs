const {test}=require('node:test');
const assert=require('node:assert/strict');
const core=require('../public/learning-core.js');
test('only graded simulations persist topic totals and hydrate those totals',()=>{
 const state=core.hydrate(null);
 const q=core.questions[0], ids=[q.id], result=core.grade({[q.id]:q.correct},ids);
 state.session={kind:'simulado'};
 core.recordResult(state,result,'2026-12-15T12:00:00Z');
 assert.deepEqual(core.hydrate(JSON.parse(JSON.stringify(state))).history[0].examTopics,[{topic:q.topic,correct:1,total:1}]);
 state.session.kind='revisao';core.recordResult(state,result,'2026-12-15T12:01:00Z');
 assert.deepEqual(state.history[0].examTopics,[]);
 state.history[1].examTopics[0].correct=2;
 assert.deepEqual(core.hydrate(state).history[1].examTopics,[]);
});
