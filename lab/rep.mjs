import { writeFileSync, appendFileSync } from 'node:fs'
export default class { 
  constructor(o={}){ this.out = process.env.REP_OUT || '/tmp/testsfast-vt/rep.json'; this.rows=[] }
  onTestModuleEnd(m){ const d=m.diagnostic(); const tests=[...m.children.allTests()].map(t=>[t.fullName,t.result().state,Math.round(t.diagnostic()?.duration??0)]);
    this.rows.push({file:m.relativeModuleId??m.moduleId,state:m.state(),...d,importDurations:undefined,tests}); 
    writeFileSync(this.out, JSON.stringify(this.rows)) }
}
