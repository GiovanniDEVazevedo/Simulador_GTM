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

test('weighted study report includes 15 São Paulo calendar days and skips review drills',()=>{
 const history=[
  {kind:'simulado',at:'2026-12-01T03:00:00Z',examTopics:[{topic:'gtm',correct:2,total:3}]},
  {kind:'simulado',at:'2026-12-01T02:59:59Z',examTopics:[{topic:'gtm',correct:0,total:8}]},
  {kind:'simulado',at:'2026-12-15T13:00:00Z',examTopics:[{topic:'gtm',correct:4,total:5}]},
  {kind:'simulado',at:'2026-12-15T15:00:00Z',examTopics:[{topic:'gtm',correct:4,total:5}]},
  {kind:'revisao',at:'2026-12-15T13:00:00Z',examTopics:[{topic:'gtm',correct:0,total:2}]},
 ];
 assert.deepEqual(core.recentExamDays(history,new Date('2026-12-15T15:01:00Z')),[
  {day:'2026-12-01',topics:[['gtm',2,3]]},
  {day:'2026-12-15',topics:[['gtm',8,10]]},
 ]);
});

test('assigned exam history stays separate from voluntary simulations and never doubles their totals',()=>{
 const state=core.hydrate(null),questions=core.questions.filter(q=>q.topic==='consent').slice(0,3),ids=questions.map(q=>q.id),answers=Object.fromEntries(questions.map(q=>[q.id,q.correct]));
 state.session={kind:'simulado'};core.recordResult(state,core.grade(answers,[ids[0]]),'2026-12-16T12:00:00Z');
 const voluntary=structuredClone(state.history[0]);
 state.session={kind:'prova-tutor',examId:'bb5117c0-49d3-4bcc-a399-ccbf73fae15c'};core.recordResult(state,core.grade(answers,ids),'2026-12-16T13:00:00Z');
 const hydrated=core.hydrate(JSON.parse(JSON.stringify(state)));
 assert.deepEqual(hydrated.history[0].examTopics,[]);assert.deepEqual(hydrated.history[1],voluntary);
 assert.deepEqual(core.recentExamDays(hydrated.history,new Date('2026-12-16T15:00:00Z')),[{day:'2026-12-16',topics:[['consent',1,1]]}]);
});
