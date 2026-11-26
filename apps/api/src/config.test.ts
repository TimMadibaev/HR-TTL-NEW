import assert from 'node:assert/strict';
import test from 'node:test';
import { booleanFlag } from './config';

test('booleanFlag uses its fallback only when the variable is absent',()=>{
  const name='TTL_HR_TEST_BOOLEAN_FLAG';
  const previous=process.env[name];
  try {
    delete process.env[name];
    assert.equal(booleanFlag(name,true),true);
    assert.equal(booleanFlag(name,false),false);
    process.env[name]='true';
    assert.equal(booleanFlag(name,false),true);
    process.env[name]='false';
    assert.equal(booleanFlag(name,true),false);
    process.env[name]='yes';
    assert.throws(()=>booleanFlag(name,false),/must be true or false/);
  } finally {
    if(previous===undefined)delete process.env[name];else process.env[name]=previous;
  }
});
